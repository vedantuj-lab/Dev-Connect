import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Bell, Check, CheckCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  NotificationRecord,
  NotificationsFeedResponse,
  PersistedNotificationRecord,
  V1NotificationType,
} from '../../../shared/src/types.ts';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews.tsx';
import { reconcileNotificationsFeed } from '../hooks/useSocket.ts';
import {
  ApiClientError,
  fetchV1Notifications,
  markAllV1NotificationsRead,
  markV1NotificationRead,
} from '../lib/apiClient.ts';
import { markNotificationRead, subscribeToNotifications } from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { useUiStore } from '../stores/useUiStore.ts';

type FilterTab = 'all' | 'unread';

const NOTIFICATION_TYPE_LABELS: Record<V1NotificationType, string> = {
  CONNECTION_REQUEST: 'Connection Request',
  CONNECTION_ACCEPTED: 'Connection Accepted',
  ENDORSEMENT: 'Skill Endorsement',
  BLOG_PUBLISHED: 'Article Published',
};

function mapFirestoreNotification(item: NotificationRecord): PersistedNotificationRecord {
  const typeMap: Record<NotificationRecord['type'], V1NotificationType> = {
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

export function NotificationsPage() {
  const { firebaseUser, sessionUser, csrfToken, authReady } = useAuthStore();
  const { socketConnected, onlineCount, setUnreadNotificationCount } = useUiStore();
  const uid = firebaseUser?.uid;

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [firestoreNotifications, setFirestoreNotifications] = useState<
    PersistedNotificationRecord[]
  >([]);
  const [firestoreLoading, setFirestoreLoading] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const notificationsQuery = useQuery({
    queryKey: ['v1Notifications', sessionUser?.id, 50],
    queryFn: async () => reconcileNotificationsFeed(await fetchV1Notifications(50), 50),
    enabled: authReady && Boolean(sessionUser?.id),
    retry: false,
  });

  const isPgUnavailable =
    notificationsQuery.error instanceof ApiClientError &&
    notificationsQuery.error.code === 'DATABASE_NOT_CONFIGURED';

  const useFirestoreFallback = Boolean(uid) && (!sessionUser || isPgUnavailable);

  useEffect(() => {
    if (!authReady || !useFirestoreFallback || !uid) {
      setFirestoreLoading(false);
      return;
    }

    setFirestoreLoading(true);
    const unsubscribe = subscribeToNotifications(
      uid,
      (items) => {
        const mapped = items.map(mapFirestoreNotification);
        setFirestoreNotifications(mapped);
        setUnreadNotificationCount(mapped.filter((item) => !item.read).length);
        setFirestoreLoading(false);
        setFirestoreError(null);
      },
      (err) => {
        setFirestoreError(err.message);
        setFirestoreLoading(false);
      },
    );

    return () => unsubscribe();
  }, [authReady, setUnreadNotificationCount, uid, useFirestoreFallback]);

  useEffect(() => {
    if (!useFirestoreFallback && notificationsQuery.data) {
      setUnreadNotificationCount(notificationsQuery.data.unreadCount);
    }
  }, [notificationsQuery.data, setUnreadNotificationCount, useFirestoreFallback]);

  const markReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      if (useFirestoreFallback) {
        await markNotificationRead(notificationId);
        return null;
      }
      return markV1NotificationRead(notificationId, csrfToken);
    },
    onSuccess: (result, notificationId) => {
      if (useFirestoreFallback) {
        setFirestoreNotifications((prev) => {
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
        const unread = firestoreNotifications.filter((n) => !n.read);
        await Promise.all(unread.map((n) => markNotificationRead(n.id)));
        return { updatedCount: unread.length, unreadCount: 0 };
      }
      return markAllV1NotificationsRead(csrfToken);
    },
    onSuccess: () => {
      if (useFirestoreFallback) {
        setFirestoreNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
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

  const allNotifications = useFirestoreFallback
    ? firestoreNotifications
    : notificationsQuery.data?.notifications ?? [];

  const unreadCount = useFirestoreFallback
    ? firestoreNotifications.filter((item) => !item.read).length
    : notificationsQuery.data?.unreadCount ??
      allNotifications.filter((item) => !item.read).length;

  const visibleNotifications =
    activeTab === 'unread'
      ? allNotifications.filter((item) => !item.read)
      : allNotifications;

  const loading = useFirestoreFallback
    ? firestoreLoading
    : notificationsQuery.isLoading;
  const errorMessage = useFirestoreFallback
    ? firestoreError
    : notificationsQuery.error
      ? notificationsQuery.error.message
      : null;
  const actionError =
    markReadMutation.error instanceof Error
      ? markReadMutation.error.message
      : markAllMutation.error instanceof Error
        ? markAllMutation.error.message
        : null;

  return (
    <AuthGate>
      <div className="max-w-3xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Real-Time Activity
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1.5">
              Notification History
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-1 font-mono tabular-nums">
              {unreadCount} unread · Socket.IO{' '}
              {socketConnected ? `connected (${onlineCount} online)` : 'reconnecting'}
            </p>
          </div>

          {unreadCount > 0 && (
            <Button
              size="sm"
              variant="secondary"
              loading={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </Button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filter notifications"
          className="flex items-center gap-1 border-b border-white/10 max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            onClick={() => setActiveTab('all')}
            className={`min-h-[42px] px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer font-mono tabular-nums ${
              activeTab === 'all'
                ? 'border-[#4F8CFF] text-[#FFFFFF]'
                : 'border-transparent text-[#A1A1AA] hover:text-[#FFFFFF]'
            }`}
          >
            All ({allNotifications.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'unread'}
            onClick={() => setActiveTab('unread')}
            className={`min-h-[42px] px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer font-mono tabular-nums ${
              activeTab === 'unread'
                ? 'border-[#4F8CFF] text-[#FFFFFF]'
                : 'border-transparent text-[#A1A1AA] hover:text-[#FFFFFF]'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>

        {actionError && <ErrorState message={actionError} />}

        {loading ? (
          <LoadingState variant="list" label="Synchronizing persisted notifications..." />
        ) : errorMessage ? (
          <ErrorState
            message={errorMessage}
            onRetry={
              useFirestoreFallback
                ? undefined
                : () => {
                    void notificationsQuery.refetch();
                  }
            }
          />
        ) : visibleNotifications.length === 0 ? (
          <EmptyState
            title={activeTab === 'unread' ? 'No unread notifications' : 'All caught up'}
            description={
              activeTab === 'unread'
                ? 'Switch to All to review past connection requests, acceptances, and endorsements.'
                : 'Connection requests, acceptances, and skill endorsements will appear here in real time.'
            }
          />
        ) : (
          <div className="space-y-3">
            {visibleNotifications.map((item) => (
              <Card
                key={item.id}
                className={`glass-interactive flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  item.read ? 'opacity-80' : 'border-[#4F8CFF]/45 bg-[#4F8CFF]/[0.05]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {item.actorAvatarUrl ? (
                    <img
                      src={item.actorAvatarUrl}
                      alt={item.actorDisplayName}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-full object-cover border border-white/15 shrink-0"
                    />
                  ) : (
                    <div className="h-9 w-9 rounded-lg bg-[#0B1020] border border-white/15 flex items-center justify-center text-[#4F8CFF] shrink-0">
                      <Bell className="h-4 w-4" />
                    </div>
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {!item.read && (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 rounded-full bg-[#4F8CFF] shrink-0"
                        />
                      )}
                      <p className="text-sm text-[#FFFFFF] break-words">{item.message}</p>
                    </div>
                    <p className="text-xs text-[#A1A1AA]">
                      {NOTIFICATION_TYPE_LABELS[item.type] ?? item.type} ·{' '}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Link
                    to={item.linkUrl || '/notifications'}
                    onClick={() => {
                      if (!item.read) {
                        markReadMutation.mutate(item.id);
                      }
                    }}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] transition-colors"
                  >
                    Open
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                  {!item.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={markReadMutation.isPending}
                      onClick={() => markReadMutation.mutate(item.id)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark Read
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AuthGate>
  );
}
