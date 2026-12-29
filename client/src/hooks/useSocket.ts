import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  NotificationsFeedResponse,
  NotificationType,
  PersistedNotificationRecord,
} from '../../../shared/src/types.ts';
import { getApiBaseUrl } from '../lib/apiClient.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { useUiStore } from '../stores/useUiStore.ts';

const seenRealtimeNotificationIds = new Set<string>();

export function resetRealtimeNotificationDedupeCache(): void {
  seenRealtimeNotificationIds.clear();
}

export function reconcileNotificationsFeed(
  feed: NotificationsFeedResponse,
  limit = 50,
): NotificationsFeedResponse {
  const byId = new Map<string, PersistedNotificationRecord>();
  for (const item of feed.notifications) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
    } else {
      byId.set(item.id, {
        ...existing,
        ...item,
        read: existing.read || item.read,
      });
    }
  }

  const notifications = Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  const computedUnread = notifications.filter((item) => !item.read).length;
  const unreadCount =
    notifications.length < limit
      ? computedUnread
      : Math.max(computedUnread, Number.isFinite(feed.unreadCount) ? feed.unreadCount : 0);

  for (const item of notifications) {
    seenRealtimeNotificationIds.add(item.id);
  }

  return {
    notifications,
    unreadCount,
  };
}

export function dedupeAndPrependNotification(
  current: NotificationsFeedResponse | undefined,
  incoming: PersistedNotificationRecord,
  limit = 50,
): { feed: NotificationsFeedResponse; inserted: boolean } {
  const existingList = current?.notifications ?? [];
  const alreadyExists = existingList.some((item) => item.id === incoming.id);

  if (alreadyExists) {
    const updated = existingList.map((item) =>
      item.id === incoming.id
        ? {
            ...item,
            ...incoming,
            read: item.read || incoming.read,
          }
        : item,
    );
    seenRealtimeNotificationIds.add(incoming.id);
    return {
      feed: {
        notifications: updated,
        unreadCount: current?.unreadCount ?? updated.filter((item) => !item.read).length,
      },
      inserted: false,
    };
  }

  const wasSeenBefore = seenRealtimeNotificationIds.has(incoming.id);
  seenRealtimeNotificationIds.add(incoming.id);

  const merged = [incoming, ...existingList]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  const baseUnread =
    current?.unreadCount ?? existingList.filter((item) => !item.read).length;
  const unreadCount =
    !wasSeenBefore && !incoming.read ? baseUnread + 1 : baseUnread;

  return {
    feed: {
      notifications: merged,
      unreadCount,
    },
    inserted: !wasSeenBefore,
  };
}

function updateCachedNotificationFeeds(
  userId: string,
  updater: (current: NotificationsFeedResponse | undefined) => NotificationsFeedResponse,
): NotificationsFeedResponse {
  let latestFeed: NotificationsFeedResponse = { notifications: [], unreadCount: 0 };

  const matchingQueries = queryClient.getQueriesData<NotificationsFeedResponse>({
    queryKey: ['v1Notifications', userId],
  });

  if (matchingQueries.length === 0) {
    latestFeed = updater(undefined);
    queryClient.setQueryData(['v1Notifications', userId, 40], latestFeed);
    return latestFeed;
  }

  for (const [queryKey, current] of matchingQueries) {
    const next = updater(current);
    queryClient.setQueryData(queryKey, next);
    latestFeed = next;
  }

  return latestFeed;
}

export function useSocketSync(): void {
  const sessionUserId = useAuthStore((s) => s.sessionUser?.id ?? null);
  const setSocketPresence = useUiStore((s) => s.setSocketPresence);
  const setUnreadNotificationCount = useUiStore((s) => s.setUnreadNotificationCount);
  const socketRef = useRef<Socket | null>(null);
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    if (!sessionUserId) {
      hasConnectedOnceRef.current = false;
      setSocketPresence(false, 0, []);
      setUnreadNotificationCount(0);
      resetRealtimeNotificationDedupeCache();
      return;
    }

    const apiBase = getApiBaseUrl();
    const socket = io(apiBase || undefined, {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      const state = useUiStore.getState();
      setSocketPresence(true, state.onlineCount, state.onlineUserIds);
      if (hasConnectedOnceRef.current) {
        socket.emit('notifications:resync');
        void queryClient.invalidateQueries({ queryKey: ['v1Notifications', sessionUserId] });
        void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUserId] });
      }
      hasConnectedOnceRef.current = true;
    });

    socket.on('disconnect', () => {
      const state = useUiStore.getState();
      setSocketPresence(false, state.onlineCount, state.onlineUserIds);
    });

    socket.on('presence:update', (payload: { onlineCount: number; onlineUserIds: string[] }) => {
      setSocketPresence(socket.connected, payload.onlineCount, payload.onlineUserIds);
    });

    socket.on('notifications:sync', (payload: NotificationsFeedResponse) => {
      const reconciled = reconcileNotificationsFeed(payload);
      const matchingQueries = queryClient.getQueriesData<NotificationsFeedResponse>({
        queryKey: ['v1Notifications', sessionUserId],
      });
      if (matchingQueries.length === 0) {
        queryClient.setQueryData(['v1Notifications', sessionUserId, 50], reconciled);
      } else {
        for (const [queryKey] of matchingQueries) {
          queryClient.setQueryData(queryKey, reconciled);
        }
      }
      setUnreadNotificationCount(reconciled.unreadCount);
    });

    socket.on('notification:new', (payload: { notification?: PersistedNotificationRecord }) => {
      const incoming = payload?.notification;
      if (!incoming || incoming.recipientId !== sessionUserId) return;

      const wasDuplicate = seenRealtimeNotificationIds.has(incoming.id);
      const nextFeed = updateCachedNotificationFeeds(sessionUserId, (current) => {
        const result = dedupeAndPrependNotification(current, incoming);
        return result.feed;
      });
      setUnreadNotificationCount(nextFeed.unreadCount);

      if (!wasDuplicate) {
        void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUserId] });
        void queryClient.invalidateQueries({ queryKey: ['v1Connections'] });
        void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      }
    });

    socket.on('notification:read', (payload: { id?: string; unreadCount?: number }) => {
      if (!payload?.id) return;
      const nextFeed = updateCachedNotificationFeeds(sessionUserId, (current) => {
        const list = (current?.notifications ?? []).map((item) =>
          item.id === payload.id ? { ...item, read: true } : item,
        );
        const unreadCount =
          typeof payload.unreadCount === 'number'
            ? payload.unreadCount
            : list.filter((item) => !item.read).length;
        return { notifications: list, unreadCount };
      });
      setUnreadNotificationCount(
        typeof payload.unreadCount === 'number' ? payload.unreadCount : nextFeed.unreadCount,
      );
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUserId] });
    });

    socket.on('notification:read_all', (payload: { unreadCount?: number }) => {
      updateCachedNotificationFeeds(sessionUserId, (current) => ({
        notifications: (current?.notifications ?? []).map((item) => ({ ...item, read: true })),
        unreadCount: typeof payload?.unreadCount === 'number' ? payload.unreadCount : 0,
      }));
      setUnreadNotificationCount(
        typeof payload?.unreadCount === 'number' ? payload.unreadCount : 0,
      );
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUserId] });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [sessionUserId, setSocketPresence, setUnreadNotificationCount]);
}

// Preserved hook signature for existing feature pages without opening duplicate sockets.
export function useSocketConnection(): {
  emitNotification: (payload: {
    recipientId: string;
    actorId: string;
    actorName: string;
    type: NotificationType;
    message: string;
  }) => void;
} {
  const emitNotification = () => {
    // PostgreSQL notifications are created & emitted strictly server-side via RealtimeNotificationHub.
    void queryClient.invalidateQueries({ queryKey: ['v1Notifications'] });
  };

  return { emitNotification };
}
