import { useMutation, useQuery } from '@tanstack/react-query';
import { MapPin, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  ConnectionRecord,
  NetworkingConnectionItem,
} from '../../../shared/src/types.ts';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SuccessBanner,
} from '../components/ui/StateViews.tsx';
import { useSocketConnection } from '../hooks/useSocket.ts';
import {
  acceptV1Connection,
  ApiClientError,
  fetchV1Connections,
  rejectV1Connection,
  removeV1Connection,
} from '../lib/apiClient.ts';
import {
  listConnections,
  removeConnection,
  respondToConnection,
} from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

const FALLBACK_AVATAR = '/src/assets/images/avatar_lead_engineer_1798377113809.jpg';

export function ConnectionsPage() {
  const { firebaseUser, sessionUser, profile, csrfToken } = useAuthStore();
  const { emitNotification } = useSocketConnection();

  const [tab, setTab] = useState<'connected' | 'incoming' | 'sent'>('connected');
  const [v1Unavailable, setV1Unavailable] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const uid = firebaseUser?.uid;
  const usingV1 = Boolean(sessionUser && !v1Unavailable);

  const v1ConnectionsQuery = useQuery({
    queryKey: ['v1Connections', sessionUser?.id],
    queryFn: async () => {
      try {
        const res = await fetchV1Connections();
        setV1Unavailable(false);
        return res;
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
          setV1Unavailable(true);
          return null;
        }
        throw err;
      }
    },
    enabled: Boolean(sessionUser && !v1Unavailable),
    retry: false,
  });

  const fsConnectionsQuery = useQuery({
    queryKey: ['connections', uid],
    queryFn: () => listConnections(uid!),
    enabled: Boolean(uid && (!sessionUser || v1Unavailable)),
  });

  const invalidateNetworkingQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['v1Connections'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
    void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['connections'] });
  };

  // --- PostgreSQL / v1 mutations ---
  const v1AcceptMutation = useMutation({
    mutationFn: async (item: NetworkingConnectionItem) => {
      setPendingId(item.id);
      const updated = await acceptV1Connection(item.id, csrfToken);
      if (sessionUser) {
        emitNotification({
          recipientId: item.requesterId,
          actorId: sessionUser.id,
          actorName: sessionUser.displayName,
          type: 'connection_accepted',
          message: `${sessionUser.displayName} accepted your connection request.`,
        });
      }
      return updated;
    },
    onSuccess: (updated) => {
      setPendingId(null);
      setActionError(null);
      setActionSuccess(`Connected with ${updated.peer.displayName}.`);
      invalidateNetworkingQueries();
    },
    onError: (err) => {
      setPendingId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to accept connection request.');
    },
  });

  const v1RejectMutation = useMutation({
    mutationFn: async (item: NetworkingConnectionItem) => {
      setPendingId(item.id);
      await rejectV1Connection(item.id, csrfToken);
      return item;
    },
    onSuccess: (item) => {
      setPendingId(null);
      setActionError(null);
      setActionSuccess(`Declined request from ${item.peer.displayName}.`);
      invalidateNetworkingQueries();
    },
    onError: (err) => {
      setPendingId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to decline connection request.');
    },
  });

  const v1RemoveMutation = useMutation({
    mutationFn: async (item: NetworkingConnectionItem) => {
      setPendingId(item.id);
      await removeV1Connection(item.id, csrfToken);
      return item;
    },
    onSuccess: (item) => {
      setPendingId(null);
      setActionError(null);
      setActionSuccess(
        item.status === 'PENDING'
          ? `Cancelled connection request to ${item.peer.displayName}.`
          : `Removed connection with ${item.peer.displayName}.`,
      );
      invalidateNetworkingQueries();
    },
    onError: (err) => {
      setPendingId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to remove connection.');
    },
  });

  // --- Firestore fallback mutations ---
  const fsRespondMutation = useMutation({
    mutationFn: async ({
      connection,
      status,
    }: {
      connection: ConnectionRecord;
      status: 'accepted' | 'declined';
    }) => {
      if (!profile) throw new Error('Profile not ready');
      setPendingId(connection.id);
      await respondToConnection(connection, profile, status);
      if (status === 'accepted') {
        emitNotification({
          recipientId: connection.requesterId,
          actorId: profile.uid,
          actorName: profile.displayName,
          type: 'connection_accepted',
          message: `${profile.displayName} accepted your connection request.`,
        });
      }
      return { connection, status };
    },
    onSuccess: ({ connection, status }) => {
      setPendingId(null);
      setActionError(null);
      setActionSuccess(
        status === 'accepted'
          ? `Connected with ${connection.requesterName}.`
          : `Declined request from ${connection.requesterName}.`,
      );
      invalidateNetworkingQueries();
    },
    onError: (err) => {
      setPendingId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Update failed');
    },
  });

  const fsRemoveMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      setPendingId(connectionId);
      await removeConnection(connectionId);
    },
    onSuccess: () => {
      setPendingId(null);
      setActionError(null);
      setActionSuccess('Connection updated.');
      invalidateNetworkingQueries();
    },
    onError: (err) => {
      setPendingId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Failed to remove connection');
    },
  });

  // Select active dataset
  const v1Overview = v1ConnectionsQuery.data;
  const v1Connected = v1Overview?.accepted ?? [];
  const v1Incoming = v1Overview?.incoming ?? [];
  const v1Sent = v1Overview?.sent ?? [];

  const fsAll = fsConnectionsQuery.data ?? [];
  const fsConnected = fsAll.filter((c) => c.status === 'accepted');
  const fsIncoming = fsAll.filter((c) => c.status === 'pending' && c.recipientId === uid);
  const fsSent = fsAll.filter((c) => c.status === 'pending' && c.requesterId === uid);

  const counts = usingV1
    ? { connected: v1Connected.length, incoming: v1Incoming.length, sent: v1Sent.length }
    : { connected: fsConnected.length, incoming: fsIncoming.length, sent: fsSent.length };

  const visibleV1 = tab === 'connected' ? v1Connected : tab === 'incoming' ? v1Incoming : v1Sent;
  const visibleFs = tab === 'connected' ? fsConnected : tab === 'incoming' ? fsIncoming : fsSent;

  const isLoading = usingV1 ? v1ConnectionsQuery.isLoading : fsConnectionsQuery.isLoading;
  const loadError = usingV1 ? v1ConnectionsQuery.error : fsConnectionsQuery.error;
  const isEmpty = usingV1 ? visibleV1.length === 0 : visibleFs.length === 0;

  return (
    <AuthGate>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Engineering Network
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1.5">
              Connections
            </h2>
            <p className="text-sm text-[#A1A1AA] mt-1">
              Manage your peer graph, respond to incoming requests, and view mutual connections.
            </p>
          </div>
          <Link to="/discover">
            <Button variant="secondary" size="sm">
              <UserPlus className="h-3.5 w-3.5" />
              Find Developers
            </Button>
          </Link>
        </div>

        {actionSuccess && (
          <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
        )}

        {actionError && <ErrorState message={actionError} />}

        <div
          role="tablist"
          aria-label="Connection categories"
          className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1020] border border-white/10 w-fit max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'connected'}
            onClick={() => setTab('connected')}
            className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer tabular-nums ${
              tab === 'connected'
                ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                : 'text-[#A1A1AA] hover:text-[#FFFFFF] font-medium'
            }`}
          >
            Connected ({counts.connected})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'incoming'}
            onClick={() => setTab('incoming')}
            className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer tabular-nums ${
              tab === 'incoming'
                ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                : 'text-[#A1A1AA] hover:text-[#FFFFFF] font-medium'
            }`}
          >
            Incoming ({counts.incoming})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sent'}
            onClick={() => setTab('sent')}
            className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer tabular-nums ${
              tab === 'sent'
                ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                : 'text-[#A1A1AA] hover:text-[#FFFFFF] font-medium'
            }`}
          >
            Sent ({counts.sent})
          </button>
        </div>

        {isLoading ? (
          <LoadingState variant="list" label="Loading your network..." />
        ) : loadError ? (
          <ErrorState
            message={loadError.message}
            onRetry={() =>
              usingV1 ? v1ConnectionsQuery.refetch() : fsConnectionsQuery.refetch()
            }
          />
        ) : isEmpty ? (
          <EmptyState
            title={`No ${tab} connections`}
            description={
              tab === 'incoming'
                ? 'You have no pending connection invitations to review right now.'
                : tab === 'sent'
                  ? 'You have no outgoing requests awaiting a response.'
                  : 'Browse Developer Discovery to connect with engineers across your stack.'
            }
            action={
              <Link to="/discover">
                <Button variant="light">Explore Directory</Button>
              </Link>
            }
          />
        ) : usingV1 ? (
          <div className="space-y-3">
            {visibleV1.map((conn) => {
              const isBusy =
                pendingId === conn.id &&
                (v1AcceptMutation.isPending ||
                  v1RejectMutation.isPending ||
                  v1RemoveMutation.isPending);
              const profilePath = `/developers/${conn.peer.username}`;

              return (
                <Card
                  key={conn.id}
                  className="glass-interactive flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    <img
                      src={conn.peer.avatarUrl || FALLBACK_AVATAR}
                      alt={conn.peer.displayName}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_AVATAR;
                      }}
                      className="h-12 w-12 rounded-xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
                    />

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <Link
                          to={profilePath}
                          className="font-display text-base font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors break-words"
                        >
                          {conn.peer.displayName}
                        </Link>
                        <span className="font-mono text-xs text-[#A1A1AA]">
                          @{conn.peer.username}
                        </span>
                      </div>

                      {conn.peer.headline && (
                        <p className="text-xs text-[#FFFFFF]/80 line-clamp-1">{conn.peer.headline}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A1A1AA]">
                        {conn.peer.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-[#A1A1AA]" />
                            {conn.peer.location}
                          </span>
                        )}
                        {conn.peer.topSkills.length > 0 && (
                          <>
                            {conn.peer.location && <span aria-hidden="true">·</span>}
                            <span className="font-mono text-[#FFFFFF]/85">
                              {conn.peer.topSkills.join(' · ')}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#8B5CF6] tabular-nums">
                          <Users className="h-3 w-3" />
                          {conn.mutualCount} mutual{' '}
                          {conn.mutualCount === 1 ? 'connection' : 'connections'}
                        </span>
                      </div>

                      {conn.mutualConnections.length > 0 && (
                        <p className="text-xs text-[#A1A1AA] pt-0.5">
                          Mutual:{' '}
                          {conn.mutualConnections.slice(0, 3).map((m, idx) => (
                            <span key={m.userId}>
                              {idx > 0 && ', '}
                              <Link
                                to={`/developers/${m.username}`}
                                className="text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
                              >
                                {m.displayName}
                              </Link>
                            </span>
                          ))}
                          {conn.mutualConnections.length > 3 &&
                            ` +${conn.mutualConnections.length - 3} more`}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link to={profilePath}>
                      <Button size="sm" variant="ghost">
                        View Profile
                      </Button>
                    </Link>

                    {tab === 'incoming' ? (
                      <>
                        <Button
                          size="sm"
                          variant="light"
                          loading={isBusy && v1AcceptMutation.isPending}
                          disabled={isBusy}
                          onClick={() => v1AcceptMutation.mutate(conn)}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={isBusy && v1RejectMutation.isPending}
                          disabled={isBusy}
                          onClick={() => v1RejectMutation.mutate(conn)}
                        >
                          Reject
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={isBusy && v1RemoveMutation.isPending}
                        disabled={isBusy}
                        onClick={() => v1RemoveMutation.mutate(conn)}
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        {tab === 'sent' ? 'Cancel Request' : 'Disconnect'}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleFs.map((conn) => {
              const peerUid = conn.requesterId === uid ? conn.recipientId : conn.requesterId;
              const peerName = conn.requesterId === uid ? conn.recipientName : conn.requesterName;
              const isBusy =
                pendingId === conn.id &&
                (fsRespondMutation.isPending || fsRemoveMutation.isPending);

              return (
                <Card
                  key={conn.id}
                  className="glass-interactive flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <Link
                      to={`/developers/${peerUid}`}
                      className="font-display text-base font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors"
                    >
                      {peerName}
                    </Link>
                    <p className="text-xs text-[#A1A1AA] mt-0.5">
                      Status: {conn.status} · Updated{' '}
                      {new Date(conn.updatedAt).toLocaleDateString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {tab === 'incoming' ? (
                      <>
                        <Button
                          size="sm"
                          variant="light"
                          loading={isBusy && fsRespondMutation.isPending}
                          onClick={() =>
                            fsRespondMutation.mutate({ connection: conn, status: 'accepted' })
                          }
                        >
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={isBusy && fsRespondMutation.isPending}
                          onClick={() =>
                            fsRespondMutation.mutate({ connection: conn, status: 'declined' })
                          }
                        >
                          Reject
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={isBusy && fsRemoveMutation.isPending}
                        onClick={() => fsRemoveMutation.mutate(conn.id)}
                      >
                        {tab === 'sent' ? 'Cancel Request' : 'Disconnect'}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AuthGate>
  );
}
