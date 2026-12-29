import type { PrismaClient } from '@prisma/client';
import type {
  NotificationsFeedResponse,
  PersistedNotificationRecord,
  V1NotificationType,
} from '../../../shared/src/types.ts';
import { ForbiddenError, NotFoundError } from './authRepository.ts';

export function resolveNotificationLink(
  type: V1NotificationType,
  actorUsername?: string | null,
): string {
  switch (type) {
    case 'CONNECTION_REQUEST':
      return '/connections?tab=incoming';
    case 'CONNECTION_ACCEPTED':
      return actorUsername ? `/developers/${actorUsername}` : '/connections';
    case 'ENDORSEMENT':
      return '/profile';
    case 'BLOG_PUBLISHED':
      return '/blogs';
    default:
      return '/notifications';
  }
}

export interface NotificationRepository {
  isReady(): boolean;
  listNotifications(recipientId: string, limit?: number): Promise<NotificationsFeedResponse>;
  markAsRead(
    notificationId: string,
    recipientId: string,
  ): Promise<{ notification: PersistedNotificationRecord; unreadCount: number }>;
  markAllAsRead(recipientId: string): Promise<{ updatedCount: number; unreadCount: number }>;
}

const notificationActorInclude = {
  actor: {
    select: {
      id: true,
      profile: {
        select: {
          username: true,
          displayName: true,
          avatarUrl: true,
        },
      },
    },
  },
};

export function mapNotificationRow(row: {
  id: string;
  recipientId: string;
  actorId: string;
  type: V1NotificationType;
  message: string;
  read: boolean;
  createdAt: Date;
  actor?: {
    profile: {
      username: string;
      displayName: string;
      avatarUrl: string | null;
    } | null;
  } | null;
}): PersistedNotificationRecord {
  const actorUsername = row.actor?.profile?.username ?? 'developer';
  const actorDisplayName = row.actor?.profile?.displayName ?? 'Developer';
  const actorAvatarUrl = row.actor?.profile?.avatarUrl ?? null;

  return {
    id: row.id,
    recipientId: row.recipientId,
    actorId: row.actorId,
    actorUsername,
    actorDisplayName,
    actorAvatarUrl,
    type: row.type,
    message: row.message,
    read: row.read,
    linkUrl: resolveNotificationLink(row.type, actorUsername),
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaNotificationRepository implements NotificationRepository {
  constructor(private readonly getClient: () => PrismaClient | null) {}

  isReady(): boolean {
    return this.getClient() !== null;
  }

  private client(): PrismaClient {
    const c = this.getClient();
    if (!c) {
      throw new Error('PostgreSQL DATABASE_URL is not configured.');
    }
    return c;
  }

  async listNotifications(
    recipientId: string,
    limit = 40,
  ): Promise<NotificationsFeedResponse> {
    const db = this.client();
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));

    const [rows, unreadCount] = await Promise.all([
      db.notification.findMany({
        where: { recipientId },
        include: notificationActorInclude,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
      }),
      db.notification.count({
        where: { recipientId, read: false },
      }),
    ]);

    return {
      notifications: rows.map(mapNotificationRow),
      unreadCount,
    };
  }

  async markAsRead(
    notificationId: string,
    recipientId: string,
  ): Promise<{ notification: PersistedNotificationRecord; unreadCount: number }> {
    const db = this.client();

    return db.$transaction(async (tx) => {
      const existing = await tx.notification.findUnique({
        where: { id: notificationId },
        include: notificationActorInclude,
      });

      if (!existing) {
        throw new NotFoundError('Notification not found.');
      }
      if (existing.recipientId !== recipientId) {
        throw new ForbiddenError('You cannot modify another developer’s notifications.');
      }

      const updated = existing.read
        ? existing
        : await tx.notification.update({
            where: { id: notificationId },
            data: { read: true },
            include: notificationActorInclude,
          });

      const unreadCount = await tx.notification.count({
        where: { recipientId, read: false },
      });

      return {
        notification: mapNotificationRow(updated),
        unreadCount,
      };
    });
  }

  async markAllAsRead(
    recipientId: string,
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    const db = this.client();

    const result = await db.notification.updateMany({
      where: { recipientId, read: false },
      data: { read: true },
    });

    return {
      updatedCount: result.count,
      unreadCount: 0,
    };
  }
}
