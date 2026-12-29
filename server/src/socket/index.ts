import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { verifyAccessToken } from '../lib/jwt.ts';
import { isAllowedSocketOrigin } from '../lib/oauthHelpers.ts';
import { AUTH_COOKIE_NAME } from '../middleware/auth.ts';
import type { AuthRepository } from '../repositories/authRepository.ts';
import type { NotificationRepository } from '../repositories/notificationRepository.ts';
import type { RealtimeNotificationHub } from './realtimeHub.ts';

export interface AttachSocketServerOptions {
  authRepo?: AuthRepository;
  notificationRepo?: NotificationRepository;
  realtimeHub?: RealtimeNotificationHub;
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function extractSocketToken(handshake: {
  headers?: Record<string, string | string[] | undefined>;
  auth?: Record<string, unknown>;
}): string | null {
  const authToken = handshake.auth?.['token'];
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.trim();
  }

  const authHeader = handshake.headers?.['authorization'];
  const headerStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof headerStr === 'string' && headerStr.startsWith('Bearer ')) {
    const bearer = headerStr.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }

  const rawCookie = handshake.headers?.['cookie'];
  const cookieStr = Array.isArray(rawCookie) ? rawCookie[0] : rawCookie;
  const cookies = parseCookieHeader(cookieStr);
  const sessionCookie = cookies[AUTH_COOKIE_NAME];
  return sessionCookie && sessionCookie.trim() ? sessionCookie.trim() : null;
}

export function attachSocketServer(
  httpServer: HttpServer,
  options: AttachSocketServerOptions = {},
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin(origin, callback) {
        if (isAllowedSocketOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error('CORS_ORIGIN_NOT_ALLOWED'));
        }
      },
      credentials: true,
    },
  });

  const { authRepo, notificationRepo, realtimeHub } = options;
  const activeSocketsByUser = new Map<string, Set<string>>();

  const broadcastPresence = () => {
    io.emit('presence:update', {
      onlineCount: activeSocketsByUser.size,
      onlineUserIds: Array.from(activeSocketsByUser.keys()),
    });
  };

  // Authenticate every socket handshake via JWT + active tokenVersion
  io.use(async (socket, next) => {
    const token = extractSocketToken(socket.handshake);
    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    try {
      const decoded = verifyAccessToken(token);
      if (authRepo && authRepo.isReady()) {
        const user = await authRepo.findUserById(decoded.sub);
        if (!user || user.tokenVersion !== decoded.tokenVersion) {
          next(new Error('SESSION_REVOKED'));
          return;
        }
        socket.data['userId'] = user.id;
        socket.data['username'] = user.profile?.username ?? 'developer';
      } else {
        socket.data['userId'] = decoded.sub;
        socket.data['username'] = decoded.email.split('@')[0] || 'developer';
      }
      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  // Forward server-persisted notification events strictly into recipient user rooms
  const unsubscribers: Array<() => void> = [];
  if (realtimeHub) {
    unsubscribers.push(
      realtimeHub.onNotificationCreated((notification) => {
        io.to(`user:${notification.recipientId}`).emit('notification:new', { notification });
      }),
      realtimeHub.onNotificationRead((payload) => {
        io.to(`user:${payload.recipientId}`).emit('notification:read', {
          id: payload.id,
          unreadCount: payload.unreadCount,
        });
      }),
      realtimeHub.onNotificationsReadAll((payload) => {
        io.to(`user:${payload.recipientId}`).emit('notification:read_all', {
          unreadCount: payload.unreadCount,
        });
      }),
    );
  }

  io.on('connection', (socket) => {
    const userId = String(socket.data['userId'] || '');
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    // Bind socket strictly to authenticated user room
    socket.join(`user:${userId}`);
    const existing = activeSocketsByUser.get(userId) ?? new Set<string>();
    existing.add(socket.id);
    activeSocketsByUser.set(userId, existing);
    broadcastPresence();

    const syncPersistedNotifications = async () => {
      if (!notificationRepo || !notificationRepo.isReady()) return;
      try {
        const feed = await notificationRepo.listNotifications(userId, 40);
        socket.emit('notifications:sync', feed);
      } catch (err) {
        console.error('Socket notification sync error:', err);
      }
    };

    // Synchronize persisted notifications immediately on connect & reconnect
    void syncPersistedNotifications();

    socket.on('notifications:resync', () => {
      void syncPersistedNotifications();
    });

    socket.on('disconnect', () => {
      const set = activeSocketsByUser.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          activeSocketsByUser.delete(userId);
        }
      }
      broadcastPresence();
    });
  });

  io.engine?.on('close', () => {
    for (const unsub of unsubscribers) unsub();
  });

  return io;
}
