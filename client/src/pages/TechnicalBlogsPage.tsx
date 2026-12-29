import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Globe,
  PenSquare,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BlogPostRecord, TechnicalBlog } from '../../../shared/src/types.ts';
import { MarkdownRenderer } from '../components/blog/MarkdownRenderer.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import {
  ApiClientError,
  deleteV1Blog,
  fetchV1Blog,
  listV1Blogs,
  setV1BlogStatus,
} from '../lib/apiClient.ts';
import {
  deleteBlog,
  getBlogById,
  listBlogs,
  saveBlog,
} from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

interface UnifiedBlogArticle {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorHeadline: string | null;
  authorAvatarUrl: string | null;
  title: string;
  slug: string;
  summary: string;
  content: string;
  tags: string[];
  readingTimeMinutes: number;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const FALLBACK_AVATAR = '/src/assets/images/avatar_lead_engineer_1798377113809.jpg';

function fromV1(b: BlogPostRecord): UnifiedBlogArticle {
  return b;
}

function fromFirestore(b: TechnicalBlog): UnifiedBlogArticle {
  return {
    id: b.id,
    authorId: b.authorId,
    authorUsername: b.authorUsername,
    authorDisplayName: b.authorName,
    authorHeadline: null,
    authorAvatarUrl: null,
    title: b.title,
    slug: b.slug,
    summary: b.excerpt,
    content: b.content,
    tags: b.tags,
    readingTimeMinutes: b.readingTimeMinutes,
    status: b.status === 'published' ? 'PUBLISHED' : 'DRAFT',
    publishedAt: b.status === 'published' ? b.updatedAt : null,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

export function TechnicalBlogsPage() {
  const { id: blogIdentifier } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { firebaseUser, sessionUser, profile, csrfToken } = useAuthStore();

  const [tab, setTab] = useState<'published' | 'mine'>('published');
  const [mineStatusFilter, setMineStatusFilter] = useState<'ALL' | 'DRAFT' | 'PUBLISHED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [v1Unavailable, setV1Unavailable] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isAuthenticated = Boolean(sessionUser || firebaseUser);
  const activeUserId = sessionUser?.id || firebaseUser?.uid;

  // Directory query (v1 PostgreSQL primary)
  const v1ListQuery = useQuery({
    queryKey: ['v1Blogs', tab, sessionUser?.id],
    queryFn: async () => {
      try {
        const res = await listV1Blogs(
          tab === 'mine' && sessionUser ? { mine: true } : undefined,
        );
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
    enabled: !blogIdentifier,
    retry: false,
  });

  // Firestore fallback directory
  const fsListQuery = useQuery({
    queryKey: ['blogs', firebaseUser?.uid],
    queryFn: () => listBlogs(firebaseUser?.uid),
    enabled: !blogIdentifier && v1Unavailable,
  });

  // Single article detail query (v1 PostgreSQL primary)
  const v1DetailQuery = useQuery({
    queryKey: ['v1Blog', blogIdentifier],
    queryFn: async () => {
      try {
        const res = await fetchV1Blog(blogIdentifier!);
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
    enabled: Boolean(blogIdentifier),
    retry: false,
  });

  // Single article detail Firestore fallback
  const fsDetailQuery = useQuery({
    queryKey: ['blog', blogIdentifier],
    queryFn: () => getBlogById(blogIdentifier!),
    enabled: Boolean(blogIdentifier && v1Unavailable),
  });

  const publishStatusMutation = useMutation({
    mutationFn: async ({
      article,
      nextStatus,
    }: {
      article: UnifiedBlogArticle;
      nextStatus: 'DRAFT' | 'PUBLISHED';
    }) => {
      if (!v1Unavailable && sessionUser) {
        await setV1BlogStatus(article.id, nextStatus, csrfToken);
        return;
      }
      if (!profile) throw new Error('Sign in to change publication status.');
      await saveBlog(profile, {
        id: article.id,
        title: article.title,
        excerpt: article.summary,
        content: article.content,
        tags: article.tags,
        status: nextStatus === 'PUBLISHED' ? 'published' : 'draft',
      });
    },
    onSuccess: (_data, variables) => {
      setActionError(null);
      setActionSuccess(
        variables.nextStatus === 'PUBLISHED'
          ? `"${variables.article.title}" is now published.`
          : `"${variables.article.title}" reverted to draft.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['v1Blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Blog', blogIdentifier] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['blog', blogIdentifier] });
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to update status.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!v1Unavailable && sessionUser) {
        await deleteV1Blog(id, csrfToken);
        return;
      }
      await deleteBlog(id);
    },
    onSuccess: () => {
      setDeleteTargetId(null);
      setActionError(null);
      setActionSuccess('Article deleted.');
      void queryClient.invalidateQueries({ queryKey: ['v1Blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Blog', blogIdentifier] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['blogs'] });
      if (blogIdentifier) {
        navigate('/blogs');
      }
    },
    onError: (err) => {
      setDeleteTargetId(null);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Failed to delete article.');
    },
  });

  const rawArticles: UnifiedBlogArticle[] = useMemo(() => {
    if (!v1Unavailable && v1ListQuery.data) {
      return v1ListQuery.data.map(fromV1);
    }
    if (fsListQuery.data) {
      return fsListQuery.data.map(fromFirestore);
    }
    return [];
  }, [v1Unavailable, v1ListQuery.data, fsListQuery.data]);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const article of rawArticles) {
      for (const tag of article.tags) {
        tagSet.add(tag);
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [rawArticles]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tagTarget = selectedTag.trim().toLowerCase();

    return rawArticles.filter((article) => {
      if (tab === 'published' && article.status !== 'PUBLISHED') {
        return false;
      }
      if (tab === 'mine') {
        if (!activeUserId || article.authorId !== activeUserId) return false;
        if (mineStatusFilter !== 'ALL' && article.status !== mineStatusFilter) return false;
      }
      if (tagTarget && !article.tags.some((t) => t.toLowerCase() === tagTarget)) {
        return false;
      }
      if (q) {
        const haystack = [
          article.title,
          article.summary,
          article.content,
          article.authorDisplayName,
          article.authorUsername,
          ...article.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [rawArticles, tab, activeUserId, mineStatusFilter, selectedTag, searchQuery]);

  // --- Single Article Detail View ---
  if (blogIdentifier) {
    const isLoading = v1DetailQuery.isLoading || (v1Unavailable && fsDetailQuery.isLoading);
    if (isLoading) return <LoadingState label="Loading technical article..." />;

    const detailError = v1DetailQuery.error || fsDetailQuery.error;
    if (detailError) {
      return (
        <div className="max-w-3xl mx-auto space-y-4 py-4">
          <Link
            to="/blogs"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Technical Blogs
          </Link>
          <ErrorState message={detailError.message} />
        </div>
      );
    }

    const article: UnifiedBlogArticle | null = v1DetailQuery.data
      ? fromV1(v1DetailQuery.data)
      : fsDetailQuery.data
        ? fromFirestore(fsDetailQuery.data)
        : null;

    if (!article) {
      return (
        <EmptyState
          title="Article not found"
          description="This technical post may have been removed or remains an unpublished draft."
          action={
            <Link to="/blogs">
              <Button variant="secondary">Back to Blogs</Button>
            </Link>
          }
        />
      );
    }

    const isAuthor = Boolean(activeUserId && article.authorId === activeUserId);
    const displayDate = article.publishedAt || article.updatedAt;

    return (
      <article className="max-w-3xl mx-auto space-y-8 py-2 sm:py-4">
        <Link
          to="/blogs"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All Technical Blogs
        </Link>

        {actionSuccess && (
          <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
        )}
        {actionError && <ErrorState message={actionError} />}

        <header className="space-y-5 pb-6 border-b border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link
              to={`/developers/${article.authorUsername || article.authorId}`}
              className="flex items-center gap-3 group"
            >
              <img
                src={article.authorAvatarUrl || FALLBACK_AVATAR}
                alt={article.authorDisplayName}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_AVATAR;
                }}
                className="h-11 w-11 rounded-xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
              />
              <div>
                <p className="text-sm font-semibold text-[#FFFFFF] group-hover:text-[#4F8CFF] transition-colors">
                  {article.authorDisplayName}
                </p>
                <p className="text-xs text-[#A1A1AA]">
                  @{article.authorUsername}
                  {article.authorHeadline ? ` · ${article.authorHeadline}` : ''}
                </p>
              </div>
            </Link>

            <div className="text-xs text-[#A1A1AA] font-mono tabular-nums">
              <span>{article.readingTimeMinutes} min read</span>
              {' · '}
              <span>{new Date(displayDate).toLocaleDateString()}</span>
              {article.status === 'DRAFT' && (
                <>
                  {' · '}
                  <span className="text-amber-300 font-sans font-medium">Unpublished Draft</span>
                </>
              )}
            </div>
          </div>

          <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-[#FFFFFF] leading-tight break-words">
            {article.title}
          </h1>

          <p className="text-base sm:text-lg text-[#A1A1AA] leading-relaxed">{article.summary}</p>

          {article.tags.length > 0 && (
            <p className="font-mono text-xs text-[#4F8CFF]">{article.tags.join(' · ')}</p>
          )}

          {isAuthor && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link to={`/blogs/${article.id}/edit`}>
                <Button size="sm" variant="secondary">
                  <PenSquare className="h-3.5 w-3.5" />
                  Edit Article
                </Button>
              </Link>
              <Button
                size="sm"
                variant={article.status === 'DRAFT' ? 'light' : 'secondary'}
                loading={publishStatusMutation.isPending}
                onClick={() =>
                  publishStatusMutation.mutate({
                    article,
                    nextStatus: article.status === 'DRAFT' ? 'PUBLISHED' : 'DRAFT',
                  })
                }
              >
                <Send className="h-3.5 w-3.5" />
                {article.status === 'DRAFT' ? 'Publish Now' : 'Revert to Draft'}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setDeleteTargetId(article.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </div>
          )}
        </header>

        <Card className="p-6 sm:p-10 bg-[#111827]/70">
          <MarkdownRenderer content={article.content} />
        </Card>

        <Dialog
          open={Boolean(deleteTargetId)}
          onClose={() => setDeleteTargetId(null)}
          title="Delete this article?"
          description="This permanently deletes the article from DevConnect Pro."
        >
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setDeleteTargetId(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => deleteTargetId && deleteMutation.mutate(deleteTargetId)}
            >
              Confirm Delete
            </Button>
          </div>
        </Dialog>
      </article>
    );
  }

  // --- Blog Directory View ---

  const directoryLoading = v1ListQuery.isLoading || (v1Unavailable && fsListQuery.isLoading);
  const directoryError = v1Unavailable ? fsListQuery.error : v1ListQuery.error;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
            Engineering Writing
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1">
            Technical Blogs
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Read deep technical notes, system design walkthroughs, and implementation studies.
          </p>
        </div>

        <Link to={isAuthenticated ? '/blogs/new' : '/login'}>
          <Button variant="light" size="sm">
            {isAuthenticated ? 'Write Article' : 'Sign in to Write'}
          </Button>
        </Link>
      </div>

      {actionSuccess && (
        <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
      )}
      {actionError && <ErrorState message={actionError} />}

      {/* Tabs + Search + Tag Filter Controls */}
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {isAuthenticated ? (
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="tablist"
                aria-label="Blog feed views"
                className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1020] border border-white/10 w-fit max-w-full overflow-x-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'published'}
                  onClick={() => setTab('published')}
                  className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                    tab === 'published'
                      ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                  }`}
                >
                  Published Feed
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'mine'}
                  onClick={() => setTab('mine')}
                  className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                    tab === 'mine'
                      ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                  }`}
                >
                  My Drafts & Articles
                </button>
              </div>

              {tab === 'mine' && (
                <div className="flex items-center gap-1.5 text-xs">
                  {(['ALL', 'DRAFT', 'PUBLISHED'] as const).map((statusOption) => (
                    <button
                      key={statusOption}
                      type="button"
                      aria-pressed={mineStatusFilter === statusOption}
                      onClick={() => setMineStatusFilter(statusOption)}
                      className={`min-h-[36px] sm:min-h-0 px-3 py-1 rounded-md border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] ${
                        mineStatusFilter === statusOption
                          ? 'border-[#4F8CFF]/60 bg-[#4F8CFF]/15 text-[#FFFFFF]'
                          : 'border-white/10 bg-[#0B1020]/85 text-[#A1A1AA] hover:text-[#FFFFFF]'
                      }`}
                    >
                      {statusOption === 'ALL'
                        ? 'All'
                        : statusOption === 'DRAFT'
                          ? 'Drafts'
                          : 'Published'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 text-xs text-[#A1A1AA]">
              <Globe className="h-3.5 w-3.5 text-[#4F8CFF]" />
              Public Technical Feed
            </div>
          )}

          <div className="relative w-full md:w-80">
            <Search className="h-4 w-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles, topics, or authors..."
              aria-label="Search technical articles"
              className="w-full min-h-[40px] rounded-lg bg-[#0B1020]/90 border border-white/10 pl-9 pr-9 py-2 text-xs text-[#FFFFFF] placeholder:text-[#A1A1AA]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/80"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear article search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {availableTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#A1A1AA] font-medium">Filter by tag:</span>
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag('')}
                className="min-h-[32px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#4F8CFF]/60 bg-[#4F8CFF]/15 text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
              >
                {selectedTag}
                <X className="h-3 w-3" />
              </button>
            )}
            {availableTags
              .filter((tag) => tag !== selectedTag)
              .slice(0, 14)
              .map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(tag)}
                  className="min-h-[32px] sm:min-h-0 px-2.5 py-1 rounded-md border border-white/10 bg-[#0B1020]/85 text-[#A1A1AA] hover:border-white/25 hover:text-[#FFFFFF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                >
                  {tag}
                </button>
              ))}
          </div>
        )}
      </div>

      {directoryLoading ? (
        <LoadingState variant="list" label="Loading technical articles..." />
      ) : directoryError ? (
        <ErrorState
          message={directoryError.message}
          onRetry={() => (v1Unavailable ? fsListQuery.refetch() : v1ListQuery.refetch())}
        />
      ) : filteredArticles.length === 0 ? (
        <EmptyState
          title={
            searchQuery || selectedTag
              ? 'No matching articles found'
              : tab === 'mine'
                ? 'You have no articles or drafts yet'
                : 'No published technical articles yet'
          }
          description={
            searchQuery || selectedTag
              ? 'Try clearing the search query or selecting a different topic tag.'
              : 'Write and publish a deep engineering walkthrough or architecture case study.'
          }
          action={
            searchQuery || selectedTag ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedTag('');
                }}
              >
                Reset Filters
              </Button>
            ) : (
              <Link to={isAuthenticated ? '/blogs/new' : '/login'}>
                <Button variant="light">Open Blog Editor</Button>
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredArticles.map((blog) => {
            const isOwn = Boolean(activeUserId && blog.authorId === activeUserId);
            const articleUrl = `/blogs/${blog.slug || blog.id}`;
            const dateLabel = new Date(blog.publishedAt || blog.updatedAt).toLocaleDateString();

            return (
              <Card key={blog.id} className="glass-interactive space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-xs text-[#A1A1AA]">
                    <Link
                      to={`/developers/${blog.authorUsername || blog.authorId}`}
                      className="inline-flex items-center gap-2 hover:text-[#4F8CFF] transition-colors"
                    >
                      <img
                        src={blog.authorAvatarUrl || FALLBACK_AVATAR}
                        alt={blog.authorDisplayName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_AVATAR;
                        }}
                        className="h-6 w-6 rounded-md object-cover border border-white/15 bg-[#0B1020]"
                      />
                      <span className="font-medium text-[#FFFFFF]">
                        {blog.authorDisplayName}
                      </span>
                    </Link>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{blog.readingTimeMinutes} min read</span>
                    <span aria-hidden="true">·</span>
                    <span>{dateLabel}</span>
                    {blog.status === 'DRAFT' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300 font-medium">Draft</span>
                      </>
                    )}
                  </div>

                  {isOwn && tab === 'mine' && (
                    <div className="flex items-center gap-2">
                      <Link to={`/blogs/${blog.id}/edit`}>
                        <Button size="sm" variant="ghost">
                          <PenSquare className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      </Link>
                      {blog.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          variant="light"
                          loading={publishStatusMutation.isPending}
                          onClick={() =>
                            publishStatusMutation.mutate({ article: blog, nextStatus: 'PUBLISHED' })
                          }
                        >
                          Publish
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${blog.title}`}
                        className="w-10 px-0 sm:w-9"
                        onClick={() => setDeleteTargetId(blog.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-400" />
                      </Button>
                    </div>
                  )}
                </div>

                <Link
                  to={articleUrl}
                  className="block font-display text-xl font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors break-words"
                >
                  {blog.title}
                </Link>

                <p className="text-sm text-[#A1A1AA] leading-relaxed">{blog.summary}</p>

                {blog.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 font-mono text-xs text-[#A1A1AA]">
                    {blog.tags.map((tag, idx) => (
                      <span key={tag} className="inline-flex items-center gap-2">
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <button
                          type="button"
                          onClick={() => setSelectedTag(tag)}
                          className="hover:text-[#4F8CFF] transition-colors cursor-pointer"
                        >
                          {tag}
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        title="Delete this article?"
        description="This permanently deletes the article from DevConnect Pro."
      >
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={() => setDeleteTargetId(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={deleteMutation.isPending}
            onClick={() => deleteTargetId && deleteMutation.mutate(deleteTargetId)}
          >
            Confirm Delete
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
