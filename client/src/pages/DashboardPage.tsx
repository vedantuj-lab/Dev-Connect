import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  FolderGit2,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ErrorState, LoadingState } from '../components/ui/StateViews.tsx';
import { ApiClientError, fetchV1Dashboard } from '../lib/apiClient.ts';
import { listBlogs, listConnections, listProjects } from '../lib/firestoreService.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { useUiStore } from '../stores/useUiStore.ts';

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'DV'
  );
}

export function DashboardPage() {
  const { firebaseUser, sessionUser, profile, authReady } = useAuthStore();
  const { socketConnected, onlineCount, unreadNotificationCount } = useUiStore();
  const uid = firebaseUser?.uid;

  const dashboardQuery = useQuery({
    queryKey: ['v1Dashboard', sessionUser?.id],
    queryFn: fetchV1Dashboard,
    enabled: authReady && Boolean(sessionUser?.id),
    retry: false,
  });

  const isPgUnavailable =
    dashboardQuery.error instanceof ApiClientError &&
    dashboardQuery.error.code === 'DATABASE_NOT_CONFIGURED';

  const useFirestoreFallback = Boolean(uid) && (!sessionUser || isPgUnavailable);

  const projectsQuery = useQuery({
    queryKey: ['projects', uid],
    queryFn: () => listProjects(uid),
    enabled: useFirestoreFallback && Boolean(uid),
  });

  const blogsQuery = useQuery({
    queryKey: ['blogs', uid],
    queryFn: () => listBlogs(uid),
    enabled: useFirestoreFallback && Boolean(uid),
  });

  const connectionsQuery = useQuery({
    queryKey: ['connections', uid],
    queryFn: () => listConnections(uid!),
    enabled: useFirestoreFallback && Boolean(uid),
  });

  const myProjects = (projectsQuery.data ?? []).filter((p) => p.ownerId === uid);
  const myBlogs = (blogsQuery.data ?? []).filter((b) => b.authorId === uid);
  const acceptedConnections = (connectionsQuery.data ?? []).filter((c) => c.status === 'accepted');
  const pendingRequests = (connectionsQuery.data ?? []).filter(
    (c) => c.status === 'pending' && c.recipientId === uid,
  );

  const welcomeName =
    sessionUser?.displayName || profile?.displayName || firebaseUser?.displayName || 'Developer';
  const handle = sessionUser?.username || profile?.username || 'developer';
  const headline =
    sessionUser?.headline || profile?.headline || 'Configure your headline in Edit Profile';

  const dashboard = dashboardQuery.data;

  const isLoading = useFirestoreFallback
    ? projectsQuery.isLoading || blogsQuery.isLoading || connectionsQuery.isLoading
    : dashboardQuery.isLoading;

  const errorMessage = useFirestoreFallback
    ? (projectsQuery.error || blogsQuery.error || connectionsQuery.error)?.message
    : dashboardQuery.error
      ? dashboardQuery.error.message
      : null;

  return (
    <AuthGate>
      <div className="space-y-6 sm:space-y-8 min-w-0">
        {/* Dashboard Overview Header */}
        <section
          aria-label="Dashboard header"
          className="rounded-2xl bg-[#111827]/75 border border-white/10 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5"
        >
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Developer Overview
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] break-words">
              Welcome back, {welcomeName}
            </h2>
            <p className="text-sm text-[#A1A1AA] truncate">
              @{handle} · {headline}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
            <Link to="/profile/edit">
              <Button variant="secondary" size="sm">
                Edit Profile
              </Button>
            </Link>
            <Link to="/portfolio">
              <Button variant="secondary" size="sm">
                Manage Projects
              </Button>
            </Link>
            <Link to="/blogs/new">
              <Button variant="light" size="sm">
                New Article
              </Button>
            </Link>
          </div>
        </section>

        {isLoading && <LoadingState variant="cards" label="Loading personalized workspace..." />}

        {errorMessage && (
          <ErrorState
            message={errorMessage}
            onRetry={
              useFirestoreFallback
                ? undefined
                : () => {
                    void dashboardQuery.refetch();
                  }
            }
          />
        )}

        {dashboard && !useFirestoreFallback && (
          <>
            {/* Profile Completion Card */}
            <Card className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-2.5 flex-1 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#4F8CFF] shrink-0" />
                    <p className="text-sm font-medium text-[#FFFFFF]">Profile Completion</p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-[#4F8CFF] tabular-nums">
                    {dashboard.profileCompletion.score}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Profile completion"
                  aria-valuenow={Math.min(100, Math.max(0, dashboard.profileCompletion.score))}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full rounded-sm bg-[#0B1020] border border-white/10 overflow-hidden"
                >
                  <div
                    className="h-full bg-gradient-to-r from-[#4F8CFF] to-[#8B5CF6] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, dashboard.profileCompletion.score))}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-[#A1A1AA] break-words">
                  {dashboard.profileCompletion.missingFields.length > 0
                    ? `Recommended next: ${dashboard.profileCompletion.missingFields.join(' · ')}`
                    : 'All developer profile sections are complete.'}
                </p>
              </div>
              <Link to="/profile/edit" className="shrink-0 self-start md:self-center">
                <Button variant="secondary" size="sm">
                  {dashboard.profileCompletion.score >= 100
                    ? 'Review Profile'
                    : 'Complete Profile'}
                </Button>
              </Link>
            </Card>

            {/* Primary Statistics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="space-y-2.5 bg-[#111827]/85">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#A1A1AA]">Total Projects</p>
                  <FolderGit2 className="h-4 w-4 text-[#4F8CFF] shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {dashboard.stats.totalProjects}
                </p>
                <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                  {dashboard.stats.publishedProjects} live · {dashboard.stats.featuredProjects} featured
                </p>
              </Card>

              <Card className="space-y-2.5 bg-[#111827]/85">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#A1A1AA]">Published Articles</p>
                  <BookOpen className="h-4 w-4 text-[#8B5CF6] shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {dashboard.stats.publishedArticles}
                </p>
                <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                  {dashboard.stats.draftArticles} drafts in progress
                </p>
              </Card>

              <Card className="space-y-2.5 bg-[#111827]/85">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#A1A1AA]">Accepted Connections</p>
                  <Users className="h-4 w-4 text-[#4F8CFF] shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {dashboard.stats.acceptedConnections}
                </p>
                <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                  {dashboard.stats.pendingIncomingConnections} pending incoming
                </p>
              </Card>

              <Card className="space-y-2.5 bg-[#111827]/85">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#A1A1AA]">Received Endorsements</p>
                  <Award className="h-4 w-4 text-[#8B5CF6] shrink-0" aria-hidden="true" />
                </div>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {dashboard.stats.receivedEndorsements}
                </p>
                <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                  {Math.max(dashboard.stats.unreadNotifications, unreadNotificationCount)} unread alerts ·{' '}
                  {socketConnected ? `${onlineCount} online` : 'reconnecting'}
                </p>
              </Card>
            </div>

            {/* Activity & Developer Suggestions */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-6 space-y-4 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Activity className="h-4 w-4 text-[#4F8CFF] shrink-0" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold text-[#FFFFFF] truncate">
                      Recent Activity
                    </h3>
                  </div>
                  <Link
                    to="/notifications"
                    className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                  >
                    Notifications →
                  </Link>
                </div>

                {dashboard.recentActivity.length === 0 ? (
                  <div className="py-6 border-t border-white/10 space-y-2">
                    <p className="text-sm text-[#FFFFFF]">No workspace activity recorded yet</p>
                    <p className="text-xs text-[#A1A1AA]">
                      Publish a project, write an article, or connect with peers to populate your timeline.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {dashboard.recentActivity.map((item) => (
                      <div
                        key={item.id}
                        className="py-3 flex items-start justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm text-[#FFFFFF] break-words">{item.summary}</p>
                          <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                            {new Date(item.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <Link
                          to={item.linkUrl || '/dashboard'}
                          className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0 inline-flex items-center gap-1 py-1"
                        >
                          View
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="lg:col-span-6 space-y-4 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Compass className="h-4 w-4 text-[#8B5CF6] shrink-0" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold text-[#FFFFFF] truncate">
                      Suggested Developers
                    </h3>
                  </div>
                  <Link
                    to="/discover"
                    className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                  >
                    Explore Directory →
                  </Link>
                </div>

                {dashboard.suggestedDevelopers.length === 0 ? (
                  <div className="py-6 border-t border-white/10 space-y-2">
                    <p className="text-sm text-[#FFFFFF]">No developer suggestions available yet</p>
                    <p className="text-xs text-[#A1A1AA]">
                      Add skills and technical interests to match with relevant engineers.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {dashboard.suggestedDevelopers.map((rec) => (
                      <div
                        key={rec.developer.userId}
                        className="py-3.5 flex items-start justify-between gap-4"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {rec.developer.avatarUrl ? (
                            <img
                              src={rec.developer.avatarUrl}
                              alt={rec.developer.displayName}
                              loading="lazy"
                              decoding="async"
                              className="h-9 w-9 rounded-full object-cover border border-white/15 shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-full bg-[#111827] border border-white/15 flex items-center justify-center text-xs font-mono font-semibold text-[#4F8CFF] shrink-0">
                              {getInitials(rec.developer.displayName)}
                            </div>
                          )}
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-medium text-[#FFFFFF] truncate">
                              {rec.developer.displayName}{' '}
                              <span className="text-xs font-normal text-[#A1A1AA]">
                                @{rec.developer.username}
                              </span>
                            </p>
                            <p className="text-xs text-[#A1A1AA] truncate">
                              {rec.developer.headline || 'Software Engineer'}
                            </p>
                            <p className="text-xs text-[#4F8CFF] truncate">{rec.summary}</p>
                          </div>
                        </div>
                        <Link
                          to={`/developers/${rec.developer.username}`}
                          className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0 py-1"
                        >
                          Profile →
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Technical Articles & Portfolio Overview */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-7 space-y-4 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <BookOpen className="h-4 w-4 text-[#4F8CFF] shrink-0" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold text-[#FFFFFF] truncate">
                      Relevant Technical Articles
                    </h3>
                  </div>
                  <Link
                    to="/blogs"
                    className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                  >
                    Browse All →
                  </Link>
                </div>

                {dashboard.relevantArticles.length === 0 ? (
                  <div className="py-6 border-t border-white/10 space-y-3">
                    <p className="text-sm text-[#FFFFFF]">No published articles match yet</p>
                    <Link to="/blogs/new">
                      <Button size="sm" variant="secondary">
                        Write an Article
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {dashboard.relevantArticles.map((article) => (
                      <div
                        key={article.id}
                        className="py-3.5 flex items-start justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <Link
                            to={`/blogs/${article.slug}`}
                            className="text-sm font-medium text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors block truncate"
                          >
                            {article.title}
                          </Link>
                          <p className="text-xs text-[#A1A1AA] line-clamp-2">{article.excerpt}</p>
                          <p className="text-xs text-[#A1A1AA]/80">
                            {article.authorDisplayName} · {article.readingTimeMinutes} min read
                            {article.matchedTags.length > 0
                              ? ` · Matches ${article.matchedTags.join(' · ')}`
                              : article.tags.length > 0
                                ? ` · ${article.tags.slice(0, 3).join(' · ')}`
                                : ''}
                          </p>
                        </div>
                        <Link
                          to={`/blogs/${article.slug}`}
                          className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0 py-1"
                        >
                          Read
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="lg:col-span-5 space-y-4 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderGit2 className="h-4 w-4 text-[#8B5CF6] shrink-0" aria-hidden="true" />
                    <h3 className="font-display text-lg font-semibold text-[#FFFFFF] truncate">
                      Your Portfolio & Drafts
                    </h3>
                  </div>
                  <Link
                    to="/portfolio"
                    className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                  >
                    Portfolio →
                  </Link>
                </div>

                {dashboard.recentProjects.length === 0 && dashboard.recentArticles.length === 0 ? (
                  <div className="py-6 border-t border-white/10 space-y-3">
                    <p className="text-sm text-[#A1A1AA]">
                      You have not created any projects or technical articles yet.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Link to="/portfolio">
                        <Button size="sm" variant="secondary">
                          Add First Project
                        </Button>
                      </Link>
                      <Link to="/blogs/new">
                        <Button size="sm" variant="secondary">
                          Draft Technical Post
                        </Button>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {dashboard.recentProjects.slice(0, 3).map((project) => (
                      <div
                        key={project.id}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#FFFFFF] truncate">
                            {project.title}
                          </p>
                          <p className="text-xs text-[#A1A1AA] truncate">
                            Project · {project.status}
                            {project.techStack.length > 0
                              ? ` · ${project.techStack.slice(0, 3).join(' · ')}`
                              : ''}
                          </p>
                        </div>
                        <Link
                          to="/portfolio"
                          className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0 py-1"
                        >
                          Open
                        </Link>
                      </div>
                    ))}
                    {dashboard.recentArticles.slice(0, 3).map((blog) => (
                      <div
                        key={blog.id}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#FFFFFF] truncate">
                            {blog.title}
                          </p>
                          <p className="text-xs text-[#A1A1AA] truncate">
                            Article · {blog.status} · {blog.readingTimeMinutes} min read
                          </p>
                        </div>
                        <Link
                          to={`/blogs/${blog.id}/edit`}
                          className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0 py-1"
                        >
                          Edit
                        </Link>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-white/10 flex items-center justify-between text-xs text-[#A1A1AA]">
                  <Link
                    to="/discover"
                    className="hover:text-[#FFFFFF] transition-colors"
                  >
                    Discover Peers
                  </Link>
                  <Link
                    to="/connections"
                    className="text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
                  >
                    Manage Connections →
                  </Link>
                </div>
              </Card>
            </div>
          </>
        )}

        {useFirestoreFallback && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="space-y-2 bg-[#111827]/85">
                <p className="text-xs font-medium text-[#A1A1AA]">Portfolio Projects</p>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {myProjects.length}
                </p>
                <p className="text-xs text-[#A1A1AA]">Shipped & documented</p>
              </Card>
              <Card className="space-y-2 bg-[#111827]/85">
                <p className="text-xs font-medium text-[#A1A1AA]">Technical Articles</p>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {myBlogs.length}
                </p>
                <p className="text-xs text-[#A1A1AA]">Drafts & published</p>
              </Card>
              <Card className="space-y-2 bg-[#111827]/85">
                <p className="text-xs font-medium text-[#A1A1AA]">Network Connections</p>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {acceptedConnections.length}
                </p>
                <p className="text-xs text-[#A1A1AA]">
                  {pendingRequests.length} pending incoming
                </p>
              </Card>
              <Card className="space-y-2 bg-[#111827]/85">
                <p className="text-xs font-medium text-[#A1A1AA]">Live Online Presence</p>
                <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFFFFF] tabular-nums">
                  {onlineCount}
                </p>
                <p className="text-xs text-[#A1A1AA]">
                  {socketConnected ? 'Real-time updates active' : 'Reconnecting'}
                </p>
              </Card>
            </div>

            <Card className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
                  Recent Portfolio & Articles
                </h3>
                <Link
                  to="/blogs/new"
                  className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
                >
                  New Article →
                </Link>
              </div>

              {myProjects.length === 0 && myBlogs.length === 0 ? (
                <div className="py-6 border-t border-white/10 space-y-3">
                  <p className="text-sm text-[#A1A1AA]">
                    You have not added any projects or technical articles yet.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Link to="/portfolio">
                      <Button size="sm" variant="secondary">
                        Add First Project
                      </Button>
                    </Link>
                    <Link to="/blogs/new">
                      <Button size="sm" variant="secondary">
                        Draft Technical Post
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/10">
                  {myProjects.slice(0, 3).map((project) => (
                    <div
                      key={project.id}
                      className="py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#FFFFFF] truncate">
                          {project.title}
                        </p>
                        <p className="text-xs text-[#A1A1AA] truncate">
                          Project · {project.techStack.join(' · ')}
                        </p>
                      </div>
                      <Link
                        to="/portfolio"
                        className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                      >
                        Open
                      </Link>
                    </div>
                  ))}
                  {myBlogs.slice(0, 3).map((blog) => (
                    <div
                      key={blog.id}
                      className="py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#FFFFFF] truncate">
                          {blog.title}
                        </p>
                        <p className="text-xs text-[#A1A1AA] truncate">
                          Article · {blog.status} · {blog.readingTimeMinutes} min read
                        </p>
                      </div>
                      <Link
                        to={`/blogs/${blog.id}/edit`}
                        className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors shrink-0"
                      >
                        Edit
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </AuthGate>
  );
}
