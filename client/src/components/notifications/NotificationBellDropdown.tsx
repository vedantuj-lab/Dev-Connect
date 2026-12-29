import { useMutation, useQuery } from '@tanstack/react-query';
import { Bell, Check, CheckCheck, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type {
  NotificationRecord,
  NotificationsFeedResponse,
  NotificationType,
  PersistedNotificationRecord,
  V1NotificationType,
} from '../../../../shared/src/types.ts';
import {
  ApiClientError,
  fetchV1Notifications,
  markAllV1NotificationsRead,
  markV1NotificationRead,
} from '../../lib/apiClient.ts';
import { markNotificationRead, subscribeToNotifications } from '../../lib/firestoreService.ts';
import { queryClient } from '../../lib/queryClient.ts';
import { useAuthStore } from '../../stores/useAuthStore.ts';
import { useUiStore } from '../../stores/useUiStore.ts';
import { reconcileNotificationsFeed } from '../../hooks/useSocket.ts';

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.max(0, Math.floor(diffMs / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString();
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'DV';
}

function mapFirestoreNotification(item: NotificationRecord): PersistedNotificationRecord {
  const typeMap: Record<NotificationType, V1NotificationType> = {
    connection_request: 'CONNECTION_REQUEST',
    connection_accepted: 'CONNECTION_ACCEPTED',
    endorsement: 'ENDORSEMENT',
    blog_published: 'BLOG_PUBLISHED',
  };
  return {
    id: item.id,
    recipientId: item.recipientId,
    actorId: item.actorId,
    actorUsername: item.actorId,
    actorDisplayName: item.actorName || 'Developer',
    actorAvatarUrl: null,
    type: typeMap[item.type] ?? 'CONNECTION_REQUEST',
    message: item.message,
    read: item.read,
    linkUrl:
      item.type === 'connection_request'
        ? '/connections?tab=incoming'
        : item.type === 'endorsement'
          ? '/profile'
          : '/connections',
    createdAt: item.createdAt,
  };
}

export function NotificationBellDropdown() {
  const { sessionUser, firebaseUser, csrfToken } = useAuthStore();
  const { socketConnected, unreadNotificationCount, setUnreadNotificationCount } = useUiStore();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [firestoreItems, setFirestoreItems] = useState<PersistedNotificationRecord[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const notificationsQuery = useQuery({
    queryKey: ['v1Notifications', sessionUser?.id, 15],
    queryFn: async () => reconcileNotificationsFeed(await fetchV1Notifications(15), 15),
    enabled: Boolean(sessionUser?.id),
    retry: false,
  });

  const isPgUnavailable =
    notificationsQuery.error instanceof ApiClientError &&
    notificationsQuery.error.code === 'DATABASE_NOT_CONFIGURED';

  const useFirestoreFallback = Boolean(firebaseUser?.uid) && (!sessionUser || isPgUnavailable);

  useEffect(() => {
    if (!useFirestoreFallback || !firebaseUser?.uid) return;
    const unsubscribe = subscribeToNotifications(
      firebaseUser.uid,
      (items) => {
        const mapped = items.map(mapFirestoreNotification);
        setFirestoreItems(mapped);
        setUnreadNotificationCount(mapped.filter((item) => !item.read).length);
      },
      () => {
        // Ignore transient Firestore listener errors in header bell
      },
    );
    return () => unsubscribe();
  }, [firebaseUser?.uid, setUnreadNotificationCount, useFirestoreFallback]);

  useEffect(() => {
    if (notificationsQuery.data && sessionUser?.id && !isPgUnavailable) {
      setUnreadNotificationCount(notificationsQuery.data.unreadCount);
    }
  }, [isPgUnavailable, notificationsQuery.data, sessionUser?.id, setUnreadNotificationCount]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const markSingleMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      if (useFirestoreFallback) {
        await markNotificationRead(notificationId);
        return null;
      }
      return markV1NotificationRead(notificationId, csrfToken);
    },
    onSuccess: (result, notificationId) => {
      if (useFirestoreFallback) {
        setFirestoreItems((prev) => {
          const next = prev.map((item) =>
            item.id === notificationId ? { ...item, read: true } : item,
          );
          setUnreadNotificationCount(next.filter((item) => !item.read).length);
          return next;
        });
        return;
      }
      if (sessionUser?.id && result) {
        const queries = queryClient.getQueriesData<NotificationsFeedResponse>({
          queryKey: ['v1Notifications', sessionUser.id],
        });
        for (const [key, feed] of queries) {
          if (!feed) continue;
          queryClient.setQueryData<NotificationsFeedResponse>(key, {
            notifications: feed.notifications.map((item) =>
              item.id === notificationId ? { ...item, read: true } : item,
            ),
            unreadCount: result.unreadCount,
          });
        }
        setUnreadNotificationCount(result.unreadCount);
        void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUser.id] });
      }
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async () => {
      if (useFirestoreFallback) {
        const unread = firestoreItems.filter((item) => !item.read);
        await Promise.all(unread.map((item) => markNotificationRead(item.id)));
        return { updatedCount: unread.length, unreadCount: 0 };
      }
      return markAllV1NotificationsRead(csrfToken);
    },
    onSuccess: () => {
      if (useFirestoreFallback) {
        setFirestoreItems((prev) => prev.map((item) => ({ ...item, read: true })));
        setUnreadNotificationCount(0);
        return;
      }
      if (sessionUser?.id) {
        const queries = queryClient.getQueriesData<NotificationsFeedResponse>({
          queryKey: ['v1Notifications', sessionUser.id],
        });
        for (const [key, feed] of queries) {
          if (!feed) continue;
          queryClient.setQueryData<NotificationsFeedResponse>(key, {
            notifications: feed.notifications.map((item) => ({ ...item, read: true })),
            unreadCount: 0,
          });
        }
        setUnreadNotificationCount(0);
        void queryClient.invalidateQueries({ queryKey: ['v1Dashboard', sessionUser.id] });
      }
    },
  });

  const items = useFirestoreFallback
    ? firestoreItems
    : notificationsQuery.data?.notifications ?? [];
  const unreadCount = useFirestoreFallback
    ? firestoreItems.filter((item) => !item.read).length
    : notificationsQuery.data?.unreadCount ?? unreadNotificationCount;

  const handleOpenNotification = (item: PersistedNotificationRecord) => {
    if (!item.read) {
      markSingleMutation.mutate(item.id);
    }
    setOpen(false);
    navigate(item.linkUrl || '/notifications');
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative h-10 w-10 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#0B1020]/90 text-[#A1A1AA] hover:text-[#FFFFFF] hover:border-[#4F8CFF]/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-md bg-[#4F8CFF] text-[#FFFFFF] text-[10px] font-mono font-semibold tabular-nums inline-flex items-center justify-center border border-[#000000]"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className="glass-panel absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-display text-sm font-semibold text-[#FFFFFF]">Notifications</p>
                <span className="text-xs font-mono tabular-nums text-[#4F8CFF]">
                  {unreadCount} unread
                </span>
              </div>
              <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                {useFirestoreFallback
                  ? 'Live workspace alerts'
                  : socketConnected
                    ? 'Real-time sync active'
                    : 'Synchronizing updates'}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                className="inline-flex items-center gap-1 py-1 px-1.5 rounded text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer shrink-0"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-white/10">
            {(markSingleMutation.error ||
              markAllMutation.error ||
              (!useFirestoreFallback && notificationsQuery.error)) && (
              <div
                role="alert"
                className="px-4 py-2.5 bg-red-950/35 border-b border-red-900/50 text-xs text-red-200"
              >
                {markSingleMutation.error instanceof Error
                  ? markSingleMutation.error.message
                  : markAllMutation.error instanceof Error
                    ? markAllMutation.error.message
                    : notificationsQuery.error instanceof Error
                      ? notificationsQuery.error.message
                      : 'Unable to update notifications.'}
              </div>
            )}
            {notificationsQuery.isLoading && !useFirestoreFallback ? (
              <div className="px-4 py-6 text-xs text-[#A1A1AA] text-center">
                Loading notifications...
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-1">
                <p className="text-sm font-medium text-[#FFFFFF]">No notifications yet</p>
                <p className="text-xs text-[#A1A1AA]">
                  Connection requests, acceptances, and skill endorsements appear here.
                </p>
              </div>
            ) : (
              items.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                    item.read
                      ? 'bg-transparent hover:bg-white/[0.04]'
                      : 'bg-[#4F8CFF]/[0.08] hover:bg-[#4F8CFF]/[0.14]'
                  }`}
                >
                  {item.actorAvatarUrl ? (
                    <img
                      src={item.actorAvatarUrl}
                      alt={item.actorDisplayName}
                      loading="lazy"
                      decoding="async"
                      className="h-8 w-8 rounded-full object-cover border border-white/15 shrink-0 mt-0.5"
                    />
                  ) : (
                    <div className="h-8 w-8 rounded-full bg-[#111827] border border-white/15 flex items-center justify-center text-[11px] font-mono font-semibold text-[#4F8CFF] shrink-0 mt-0.5">
                      {getInitials(item.actorDisplayName)}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenNotification(item)}
                    className="flex-1 min-w-0 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                  >
                    <div className="flex items-start gap-2">
                      {!item.read && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[#4F8CFF] shrink-0 mt-1.5"
                        />
                      )}
                      <p
                        className={`text-xs leading-relaxed break-words ${
                          item.read ? 'text-[#A1A1AA]' : 'text-[#FFFFFF] font-medium'
                        }`}
                      >
                        {item.message}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#A1A1AA]/80 mt-1">
                      {formatRelativeTime(item.createdAt)}
                    </p>
                  </button>

                  {!item.read && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markSingleMutation.mutate(item.id);
                      }}
                      title="Mark notification as read"
                      aria-label={`Mark notification from ${item.actorDisplayName} as read`}
                      className="h-9 w-9 sm:h-7 sm:w-7 rounded-md inline-flex items-center justify-center text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.08] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-white/10 bg-[#0B1020]">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
            >
              <span>View full notification history</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
