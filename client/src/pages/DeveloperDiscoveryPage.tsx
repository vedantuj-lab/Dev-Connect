import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  MapPin,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  DeveloperConnectionState,
  DeveloperDirectoryCard,
  DeveloperDirectoryResponse,
  DeveloperRecommendation,
  DiscoverySortOption,
} from '../../../shared/src/types.ts';
import { evaluateDeveloperRecommendation } from '../../../shared/src/validation.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import { useSocketConnection } from '../hooks/useSocket.ts';
import {
  ApiClientError,
  fetchV1DeveloperRecommendations,
  searchV1Developers,
  sendV1ConnectionRequest,
} from '../lib/apiClient.ts';
import {
  listConnections,
  listProjects,
  listPublicDevelopers,
  sendConnectionRequest,
} from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

const FALLBACK_AVATAR = '/src/assets/images/avatar_lead_engineer_1798377113809.jpg';
const PAGE_LIMIT = 8;

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function connectionStatusLabel(state: DeveloperConnectionState): string {
  switch (state) {
    case 'ACCEPTED':
      return 'Connected';
    case 'PENDING_SENT':
      return 'Request Sent';
    case 'PENDING_RECEIVED':
      return 'Respond to Request';
    case 'DECLINED':
      return 'Declined';
    case 'SELF':
      return 'Your Profile';
    default:
      return 'Not Connected';
  }
}

export function DeveloperDiscoveryPage() {
  const { firebaseUser, sessionUser, profile: currentProfile, csrfToken } = useAuthStore();
  const { emitNotification } = useSocketConnection();

  const [rawQuery, setRawQuery] = useState('');
  const debouncedQuery = useDebouncedValue(rawQuery, 300);

  const [skillFilter, setSkillFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [interestFilter, setInterestFilter] = useState('');
  const [openToWorkOnly, setOpenToWorkOnly] = useState(false);
  const [sortBy, setSortBy] = useState<DiscoverySortOption>('relevance');
  const [page, setPage] = useState(1);

  const [v1Unavailable, setV1Unavailable] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);

  const activeUserId = sessionUser?.id || firebaseUser?.uid;
  const activeDisplayName = sessionUser?.displayName || currentProfile?.displayName || 'Developer';

  const hasActiveFilters = Boolean(
    debouncedQuery.trim() ||
      rawQuery.trim() ||
      skillFilter ||
      locationFilter ||
      interestFilter ||
      openToWorkOnly ||
      sortBy !== 'relevance',
  );

  // Reset to page 1 when search/filters/sort change
  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, skillFilter, locationFilter, interestFilter, openToWorkOnly, sortBy]);

  // Primary PostgreSQL-backed search & pagination
  const v1DirectoryQuery = useQuery({
    queryKey: [
      'v1Developers',
      sessionUser?.id ?? 'anon',
      debouncedQuery,
      skillFilter,
      locationFilter,
      interestFilter,
      openToWorkOnly,
      sortBy,
      page,
    ],
    queryFn: async () => {
      try {
        const res = await searchV1Developers({
          q: debouncedQuery,
          skill: skillFilter,
          location: locationFilter,
          interest: interestFilter,
          openToWork: openToWorkOnly,
          sort: sortBy,
          page,
          limit: PAGE_LIMIT,
        });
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
    retry: false,
  });

  // Explainable peer recommendations (authenticated)
  const v1RecsQuery = useQuery({
    queryKey: ['v1DeveloperRecommendations', sessionUser?.id],
    queryFn: () => fetchV1DeveloperRecommendations(4),
    enabled: Boolean(sessionUser && !v1Unavailable),
    retry: false,
  });

  // Firestore fallback queries (strictly when DATABASE_URL is absent)
  const fsDevelopersQuery = useQuery({
    queryKey: ['developers'],
    queryFn: listPublicDevelopers,
    enabled: v1Unavailable,
  });

  const fsProjectsQuery = useQuery({
    queryKey: ['projects', firebaseUser?.uid],
    queryFn: () => listProjects(firebaseUser?.uid),
    enabled: v1Unavailable,
  });

  const fsConnectionsQuery = useQuery({
    queryKey: ['connections', firebaseUser?.uid],
    queryFn: () => listConnections(firebaseUser!.uid),
    enabled: v1Unavailable && Boolean(firebaseUser?.uid),
  });

  const fsFallbackData = useMemo((): {
    directory: DeveloperDirectoryResponse;
    recommendations: DeveloperRecommendation[];
  } | null => {
    if (!v1Unavailable || !fsDevelopersQuery.data) return null;

    const allDevs = fsDevelopersQuery.data;
    const allProjects = fsProjectsQuery.data ?? [];
    const conns = fsConnectionsQuery.data ?? [];

    const toCard = (dev: (typeof allDevs)[number]): DeveloperDirectoryCard => {
      const devProjects = allProjects.filter((p) => p.ownerId === dev.uid);
      const featuredProj = devProjects.find((p) => p.featured) || devProjects[0] || null;
      const rel = firebaseUser?.uid
        ? conns.find((c) => c.participants.includes(dev.uid))
        : undefined;

      let connectionState: DeveloperConnectionState = 'NONE';
      if (firebaseUser?.uid === dev.uid) {
        connectionState = 'SELF';
      } else if (rel) {
        if (rel.status === 'accepted') connectionState = 'ACCEPTED';
        else if (rel.status === 'declined') connectionState = 'DECLINED';
        else connectionState = rel.requesterId === firebaseUser?.uid ? 'PENDING_SENT' : 'PENDING_RECEIVED';
      }

      return {
        userId: dev.uid,
        username: dev.username,
        displayName: dev.displayName,
        headline: dev.headline ?? null,
        location: dev.location ?? null,
        avatarUrl: dev.avatarUrl ?? null,
        openToWork: dev.openToWork,
        topSkills: dev.skills.slice(0, 5),
        interests: dev.interests ?? [],
        featuredProject: featuredProj
          ? {
              id: featuredProj.id,
              title: featuredProj.title,
              slug: featuredProj.title.toLowerCase().replace(/\s+/g, '-'),
              summary: featuredProj.summary,
              techStack: featuredProj.techStack,
              featured: featuredProj.featured,
            }
          : null,
        connectionState,
        joinedAt: dev.createdAt,
      };
    };

    const cards = allDevs.map(toCard);

    const skillSet = new Set<string>();
    const locationSet = new Set<string>();
    const interestSet = new Set<string>();
    for (const c of cards) {
      c.topSkills.forEach((s) => skillSet.add(s));
      if (c.location) locationSet.add(c.location);
      c.interests.forEach((i) => interestSet.add(i));
    }

    const qLower = debouncedQuery.trim().toLowerCase();
    const filtered = cards.filter((c) => {
      if (openToWorkOnly && !c.openToWork) return false;
      if (skillFilter && !c.topSkills.some((s) => s.toLowerCase() === skillFilter.toLowerCase())) {
        return false;
      }
      if (
        locationFilter &&
        !(c.location || '').toLowerCase().includes(locationFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        interestFilter &&
        !c.interests.some((i) => i.toLowerCase().includes(interestFilter.toLowerCase()))
      ) {
        return false;
      }
      if (qLower) {
        const hit =
          c.displayName.toLowerCase().includes(qLower) ||
          c.username.toLowerCase().includes(qLower) ||
          (c.location || '').toLowerCase().includes(qLower) ||
          (c.headline || '').toLowerCase().includes(qLower) ||
          c.topSkills.some((s) => s.toLowerCase().includes(qLower)) ||
          c.interests.some((i) => i.toLowerCase().includes(qLower));
        if (!hit) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'recent') return b.joinedAt.localeCompare(a.joinedAt);
      if (sortBy === 'alphabetical') return a.displayName.localeCompare(b.displayName);
      // Relevance
      const scoreCard = (item: DeveloperDirectoryCard) => {
        let s = (item.featuredProject?.featured ? 5 : 0) + (item.openToWork ? 2 : 0);
        if (qLower) {
          if (item.displayName.toLowerCase().includes(qLower)) s += 20;
          if (item.username.toLowerCase().includes(qLower)) s += 20;
          if (item.topSkills.some((sk) => sk.toLowerCase().includes(qLower))) s += 15;
          if (item.interests.some((i) => i.toLowerCase().includes(qLower))) s += 10;
          if ((item.location || '').toLowerCase().includes(qLower)) s += 8;
        }
        return s;
      };
      return scoreCard(b) - scoreCard(a);
    });

    const totalItems = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
    const safePage = Math.min(page, totalPages);
    const paged = sorted.slice((safePage - 1) * PAGE_LIMIT, safePage * PAGE_LIMIT);

    // Recommendations for authenticated Firestore user
    const recommendations: DeveloperRecommendation[] = [];
    if (firebaseUser?.uid && currentProfile) {
      const acceptedPeers = new Set(
        conns
          .filter((c) => c.status === 'accepted')
          .map((c) => (c.requesterId === firebaseUser.uid ? c.recipientId : c.requesterId)),
      );
      for (const card of cards) {
        if (card.connectionState !== 'NONE') continue;
        const evalRes = evaluateDeveloperRecommendation({
          viewerSkills: currentProfile.skills,
          viewerInterests: currentProfile.interests ?? [],
          viewerAcceptedPeerIds: acceptedPeers,
          candidateSkills: card.topSkills,
          candidateInterests: card.interests,
          candidateAcceptedPeers: [],
        });
        if (evalRes.score > 0 && evalRes.reasons.length > 0) {
          recommendations.push({
            developer: card,
            score: evalRes.score,
            reasons: evalRes.reasons,
            summary: evalRes.summary,
          });
        }
      }
      recommendations.sort((a, b) => b.score - a.score);
    }

    return {
      directory: {
        developers: paged,
        pagination: {
          page: safePage,
          limit: PAGE_LIMIT,
          totalItems,
          totalPages,
          hasNextPage: safePage < totalPages && totalItems > 0,
          hasPreviousPage: safePage > 1,
        },
        facets: {
          skills: Array.from(skillSet).sort(),
          locations: Array.from(locationSet).sort(),
          interests: Array.from(interestSet).sort(),
        },
        sort: sortBy,
      },
      recommendations: recommendations.slice(0, 4),
    };
  }, [
    v1Unavailable,
    fsDevelopersQuery.data,
    fsProjectsQuery.data,
    fsConnectionsQuery.data,
    firebaseUser?.uid,
    currentProfile,
    debouncedQuery,
    skillFilter,
    locationFilter,
    interestFilter,
    openToWorkOnly,
    sortBy,
    page,
  ]);

  const connectMutation = useMutation({
    mutationFn: async (target: DeveloperDirectoryCard) => {
      setPendingTargetId(target.userId);
      if (!v1Unavailable && sessionUser) {
        const res = await sendV1ConnectionRequest(target.userId, csrfToken);
        emitNotification({
          recipientId: target.userId,
          actorId: sessionUser.id,
          actorName: activeDisplayName,
          type: 'connection_request',
          message: `${activeDisplayName} sent you a connection request.`,
        });
        return res;
      }

      if (!currentProfile) throw new Error('Sign in to send connection requests.');
      const fsDevs = fsDevelopersQuery.data ?? [];
      const fsTarget = fsDevs.find((d) => d.uid === target.userId);
      if (!fsTarget) throw new Error('Target developer profile unavailable.');
      await sendConnectionRequest(currentProfile, fsTarget);
      emitNotification({
        recipientId: fsTarget.uid,
        actorId: currentProfile.uid,
        actorName: currentProfile.displayName,
        type: 'connection_request',
        message: `${currentProfile.displayName} sent you a connection request.`,
      });
      return { connectionId: target.userId, status: 'PENDING_SENT' as const };
    },
    onSuccess: (_res, target) => {
      setPendingTargetId(null);
      setConnectError(null);
      setConnectSuccess(`Connection request sent to ${target.displayName}.`);
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Connections'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['connections'] });
    },
    onError: (err) => {
      setPendingTargetId(null);
      setConnectSuccess(null);
      setConnectError(err instanceof Error ? err.message : 'Unable to send connection request.');
    },
  });

  const directoryData = !v1Unavailable
    ? v1DirectoryQuery.data
    : fsFallbackData?.directory ?? null;
  const recommendations = !v1Unavailable
    ? (v1RecsQuery.data ?? [])
    : (fsFallbackData?.recommendations ?? []);

  const isLoading = v1DirectoryQuery.isLoading || (v1Unavailable && fsDevelopersQuery.isLoading);
  const loadError = v1Unavailable ? fsDevelopersQuery.error : v1DirectoryQuery.error;

  const clearFilters = () => {
    setRawQuery('');
    setSkillFilter('');
    setLocationFilter('');
    setInterestFilter('');
    setOpenToWorkOnly(false);
    setSortBy('relevance');
    setPage(1);
  };

  const facets = directoryData?.facets ?? { skills: [], locations: [], interests: [] };
  const pagination = directoryData?.pagination;
  const developers = directoryData?.developers ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
            Engineering Network
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1.5">
            Developer Discovery
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Find engineers by name, username, technical stack, location, or engineering interests.
          </p>
        </div>

        {pagination && (
          <p className="font-mono text-xs text-[#A1A1AA] tabular-nums">
            {pagination.totalItems} {pagination.totalItems === 1 ? 'developer' : 'developers'} matched
          </p>
        )}
      </div>

      {connectSuccess && (
        <SuccessBanner message={connectSuccess} onDismiss={() => setConnectSuccess(null)} />
      )}
      {connectError && <ErrorState message={connectError} />}

      {/* Search, Filter & Sort Controls */}
      <Card className="space-y-4 bg-[#111827]/75 border-white/10">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search developers by name, username, skill, location, or interest"
              placeholder="Search by full name, @username, skill, location, or interest..."
              value={rawQuery}
              onChange={(e) => setRawQuery(e.target.value)}
              className="w-full min-h-[42px] rounded-lg bg-[#0B1020]/90 border border-white/10 pl-10 pr-10 py-2.5 text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/70 focus-visible:border-[#4F8CFF]/60 transition-colors"
            />
            {rawQuery && (
              <button
                type="button"
                onClick={() => setRawQuery('')}
                aria-label="Clear search query"
                className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-md text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              aria-pressed={openToWorkOnly}
              onClick={() => setOpenToWorkOnly((v) => !v)}
              className={`min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                openToWorkOnly
                  ? 'bg-[#4F8CFF]/15 border-[#4F8CFF]/60 text-[#FFFFFF]'
                  : 'bg-[#0B1020]/90 border-white/10 text-[#A1A1AA] hover:text-[#FFFFFF] hover:border-white/25'
              }`}
            >
              {openToWorkOnly ? 'Open to Work: On' : 'Open to Work'}
            </button>

            <label className="flex items-center gap-2 text-xs text-[#A1A1AA]">
              <span className="whitespace-nowrap">Sort:</span>
              <select
                aria-label="Sort developers"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as DiscoverySortOption)}
                className="min-h-[42px] rounded-lg bg-[#0B1020]/90 border border-white/10 px-3 py-2 text-xs text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/70"
              >
                <option value="relevance">Relevance</option>
                <option value="recent">Recently Joined</option>
                <option value="alphabetical">Alphabetical (A–Z)</option>
              </select>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div>
            <label htmlFor="filter-skill" className="block text-[11px] font-medium text-[#A1A1AA] mb-1">
              Skill Filter
            </label>
            <select
              id="filter-skill"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-lg bg-[#0B1020]/90 border border-white/10 px-3 py-2 text-xs text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/70"
            >
              <option value="">All Skills</option>
              {facets.skills.map((skill) => (
                <option key={skill} value={skill}>
                  {skill}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-location" className="block text-[11px] font-medium text-[#A1A1AA] mb-1">
              Location Filter
            </label>
            <select
              id="filter-location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-lg bg-[#0B1020]/90 border border-white/10 px-3 py-2 text-xs text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/70"
            >
              <option value="">All Locations</option>
              {facets.locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-interest" className="block text-[11px] font-medium text-[#A1A1AA] mb-1">
              Technical Interest
            </label>
            <select
              id="filter-interest"
              value={interestFilter}
              onChange={(e) => setInterestFilter(e.target.value)}
              className="w-full min-h-[42px] rounded-lg bg-[#0B1020]/90 border border-white/10 px-3 py-2 text-xs text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/70"
            >
              <option value="">All Interests</option>
              {facets.interests.map((interest) => (
                <option key={interest} value={interest}>
                  {interest}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/10 text-xs">
            <p className="text-[#A1A1AA]">
              Active filters:{' '}
              <span className="text-[#FFFFFF]">
                {[
                  debouncedQuery && `Query "${debouncedQuery}"`,
                  skillFilter && `Skill: ${skillFilter}`,
                  locationFilter && `Location: ${locationFilter}`,
                  interestFilter && `Interest: ${interestFilter}`,
                  openToWorkOnly && 'Open to Work',
                  sortBy !== 'relevance' && `Sort: ${sortBy}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Typing...'}
              </span>
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors font-medium cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filters
            </button>
          </div>
        )}
      </Card>

      {/* Explainable Peer Recommendations (for signed-in developers when browsing unfiltered page 1) */}
      {activeUserId && !hasActiveFilters && page === 1 && recommendations.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#FFFFFF] inline-flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#8B5CF6]" />
                Recommended Peers for Your Stack
              </h3>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Matched transparently from your shared skills, complementary technologies, interests, and mutual connections.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec) => {
              const dev = rec.developer;
              return (
                <Card
                  key={dev.userId}
                  className="glass-interactive space-y-3 border-[#8B5CF6]/35"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <img
                        src={dev.avatarUrl || FALLBACK_AVATAR}
                        alt={dev.displayName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_AVATAR;
                        }}
                        className="h-11 w-11 rounded-xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <Link
                            to={`/developers/${dev.username || dev.userId}`}
                            className="font-display text-sm font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors truncate"
                          >
                            {dev.displayName}
                          </Link>
                          <span className="font-mono text-xs text-[#A1A1AA]">@{dev.username}</span>
                        </div>
                        <p className="text-xs text-[#FFFFFF]/80 truncate">
                          {dev.headline || 'Software Engineer'}
                        </p>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="light"
                      loading={connectMutation.isPending && pendingTargetId === dev.userId}
                      onClick={() => connectMutation.mutate(dev)}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Connect
                    </Button>
                  </div>

                  <p className="text-xs text-[#A1A1AA] leading-relaxed border-t border-white/10 pt-2.5">
                    {rec.summary}
                  </p>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Directory Results */}
      {isLoading ? (
        <LoadingState variant="cards" label="Searching developer directory..." />
      ) : loadError ? (
        <ErrorState
          message={loadError.message}
          onRetry={() => (v1Unavailable ? fsDevelopersQuery.refetch() : v1DirectoryQuery.refetch())}
        />
      ) : developers.length === 0 ? (
        <EmptyState
          title="No matching developers found"
          description="Try broadening your search query, clearing one or more filters, or checking another location."
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear All Filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {developers.map((dev) => {
              const profilePath = `/developers/${dev.username || dev.userId}`;
              const connLabel = connectionStatusLabel(dev.connectionState);

              return (
                <Card
                  key={dev.userId}
                  className="glass-interactive flex flex-col justify-between gap-5 min-w-0"
                >
                  <div className="space-y-4">
                    <div className="flex items-start gap-4">
                      <img
                        src={dev.avatarUrl || FALLBACK_AVATAR}
                        alt={dev.displayName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_AVATAR;
                        }}
                        className="h-14 w-14 rounded-2xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                            <Link
                              to={profilePath}
                              className="font-display text-base font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors truncate"
                            >
                              {dev.displayName}
                            </Link>
                            <span className="font-mono text-xs text-[#A1A1AA]">
                              @{dev.username}
                            </span>
                          </div>
                          {dev.openToWork && (
                            <span className="text-xs font-medium text-[#8B5CF6] whitespace-nowrap">
                              Open to Work
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#FFFFFF]/80 line-clamp-2">
                          {dev.headline || 'Software Engineer'}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A1A1AA] pt-0.5">
                          {dev.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-[#A1A1AA]" />
                              {dev.location}
                            </span>
                          )}
                          {dev.location && dev.topSkills.length > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          {dev.topSkills.length > 0 ? (
                            <span className="font-mono text-[#FFFFFF]/85">
                              {dev.topSkills.join(' · ')}
                            </span>
                          ) : (
                            <span>No public skills listed</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {dev.featuredProject && (
                      <div className="pt-3 border-t border-white/10 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
                            <FolderGit2 className="h-3.5 w-3.5 text-[#4F8CFF]" />
                            {dev.featuredProject.featured ? 'Featured Project' : 'Latest Project'}
                          </span>
                          <Link
                            to={`/projects/${dev.featuredProject.id}`}
                            className="font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors truncate"
                          >
                            {dev.featuredProject.title}
                          </Link>
                        </div>
                        <p className="text-xs text-[#A1A1AA] line-clamp-1">
                          {dev.featuredProject.summary}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-3">
                    <span className="text-xs text-[#A1A1AA]">
                      {activeUserId ? connLabel : 'Public Developer Profile'}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link to={profilePath}>
                        <Button size="sm" variant="ghost">
                          View Profile
                        </Button>
                      </Link>

                      {activeUserId && dev.connectionState === 'NONE' && (
                        <Button
                          size="sm"
                          variant="light"
                          loading={connectMutation.isPending && pendingTargetId === dev.userId}
                          onClick={() => connectMutation.mutate(dev)}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Connect
                        </Button>
                      )}

                      {activeUserId &&
                        (dev.connectionState === 'ACCEPTED' ||
                          dev.connectionState === 'PENDING_SENT' ||
                          dev.connectionState === 'PENDING_RECEIVED') && (
                          <Link to="/connections">
                            <Button size="sm" variant="secondary">
                              <UserCheck className="h-3.5 w-3.5" />
                              {dev.connectionState === 'ACCEPTED'
                                ? 'Connected'
                                : dev.connectionState === 'PENDING_SENT'
                                  ? 'Pending'
                                  : 'Respond'}
                            </Button>
                          </Link>
                        )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Pagination Controls */}
          {pagination && pagination.totalPages > 1 && (
            <nav
              aria-label="Developer directory pagination"
              className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-white/10"
            >
              <p className="font-mono text-xs text-[#A1A1AA] tabular-nums">
                Page {pagination.page} of {pagination.totalPages} · {pagination.totalItems} total
              </p>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!pagination.hasPreviousPage}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </Button>

                {Array.from({ length: pagination.totalPages }, (_, i) => i + 1)
                  .slice(
                    Math.max(0, pagination.page - 3),
                    Math.min(pagination.totalPages, pagination.page + 2),
                  )
                  .map((pNum) => (
                    <button
                      key={pNum}
                      type="button"
                      aria-label={`Page ${pNum}`}
                      aria-current={pNum === pagination.page ? 'page' : undefined}
                      onClick={() => setPage(pNum)}
                      className={`min-h-[40px] sm:min-h-0 min-w-[40px] sm:min-w-[34px] px-3 py-1.5 rounded-lg font-mono text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                        pNum === pagination.page
                          ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                          : 'bg-[#0B1020] border border-white/10 text-[#A1A1AA] hover:text-[#FFFFFF] hover:border-white/25'
                      }`}
                    >
                      {pNum}
                    </button>
                  ))}

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!pagination.hasNextPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
