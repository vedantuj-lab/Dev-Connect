import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Bold,
  Code2,
  Eye,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  PenLine,
  SplitSquareHorizontal,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  blogInputSchema,
  estimateReadingTimeMinutes,
  findUnsafeMarkdownUrls,
  isSafeMarkdownUrl,
  slugifyTitle,
  v1BlogInputSchema,
} from '../../../shared/src/validation.ts';
import { MarkdownRenderer } from '../components/blog/MarkdownRenderer.tsx';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { Input, Textarea } from '../components/ui/Input.tsx';
import { ErrorState, LoadingState } from '../components/ui/StateViews.tsx';
import {
  ApiClientError,
  createV1Blog,
  deleteV1Blog,
  fetchV1Blog,
  updateV1Blog,
} from '../lib/apiClient.ts';
import { deleteBlog, getBlogById, saveBlog } from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

type EditorMode = 'split' | 'write' | 'preview';

export function BlogEditorPage() {
  const { id: blogId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { profile, sessionUser, firebaseUser, csrfToken } = useAuthStore();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [summary, setSummary] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [content, setContent] = useState('');
  const [currentStatus, setCurrentStatus] = useState<'DRAFT' | 'PUBLISHED'>('DRAFT');
  const [mode, setMode] = useState<EditorMode>('split');
  const [error, setError] = useState<string | null>(null);
  const [v1Unavailable, setV1Unavailable] = useState(false);

  // Safe Link / Image insert modal (replaces window.prompt & blocks unsafe URLs)
  const [insertKind, setInsertKind] = useState<'link' | 'image' | null>(null);
  const [insertLabel, setInsertLabel] = useState('');
  const [insertUrl, setInsertUrl] = useState('');
  const [insertError, setInsertError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const v1ExistingQuery = useQuery({
    queryKey: ['v1Blog', blogId],
    queryFn: async () => {
      try {
        const blog = await fetchV1Blog(blogId!);
        setV1Unavailable(false);
        return blog;
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
          setV1Unavailable(true);
          return null;
        }
        throw err;
      }
    },
    enabled: Boolean(blogId),
    retry: false,
  });

  const fsExistingQuery = useQuery({
    queryKey: ['blog', blogId],
    queryFn: () => getBlogById(blogId!),
    enabled: Boolean(blogId && v1Unavailable),
  });

  useEffect(() => {
    const v1 = v1ExistingQuery.data;
    if (v1) {
      setTitle(v1.title);
      setSlug(v1.slug);
      setSummary(v1.summary);
      setTagsText(v1.tags.join(', '));
      setContent(v1.content);
      setCurrentStatus(v1.status);
      return;
    }
    const fs = fsExistingQuery.data;
    if (fs) {
      setTitle(fs.title);
      setSlug(fs.slug);
      setSummary(fs.excerpt);
      setTagsText(fs.tags.join(', '));
      setContent(fs.content);
      setCurrentStatus(fs.status === 'published' ? 'PUBLISHED' : 'DRAFT');
    }
  }, [v1ExistingQuery.data, fsExistingQuery.data]);

  const parsedTags = tagsText
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);

  const insertSnippet = (before: string, after = '', fallbackText = '') => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}${prev ? '\n' : ''}${before}${fallbackText}${after}`);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || fallbackText;
    const nextValue = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    setContent(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + before.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleConfirmInsert = (e: FormEvent) => {
    e.preventDefault();
    const trimmedUrl = insertUrl.trim();
    if (!isSafeMarkdownUrl(trimmedUrl) || (insertKind === 'image' && trimmedUrl.startsWith('mailto:'))) {
      setInsertError('Enter a valid https://, http://, or / relative URL. Unsafe protocols are blocked.');
      return;
    }
    const label = insertLabel.trim() || (insertKind === 'image' ? 'Architecture diagram' : 'Reference link');
    const markdown = insertKind === 'image' ? `![${label}](${trimmedUrl})` : `[${label}](${trimmedUrl})`;
    insertSnippet(markdown);
    setInsertKind(null);
    setInsertLabel('');
    setInsertUrl('');
    setInsertError(null);
  };

  const saveMutation = useMutation({
    mutationFn: async (targetStatus: 'DRAFT' | 'PUBLISHED') => {
      const unsafeUrls = findUnsafeMarkdownUrls(content);
      if (unsafeUrls.length > 0) {
        throw new Error(
          `Unsafe URL detected (${unsafeUrls[0]}). Only https://, http://, mailto:, and relative paths are allowed.`,
        );
      }

      if (!v1Unavailable && sessionUser) {
        const parsed = v1BlogInputSchema.safeParse({
          title,
          ...(slug.trim() ? { slug: slug.trim() } : {}),
          summary,
          content,
          tags: parsedTags,
          status: targetStatus,
        });
        if (!parsed.success) {
          const firstErr = Object.values(parsed.error.flatten().fieldErrors).flat()[0];
          throw new Error(firstErr || 'Please check article fields.');
        }

        try {
          const saved = blogId
            ? await updateV1Blog(blogId, parsed.data, csrfToken)
            : await createV1Blog(parsed.data, csrfToken);
          return { routeKey: saved.slug || saved.id, id: saved.id, slug: saved.slug };
        } catch (err) {
          if (!(err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED')) {
            throw err;
          }
          setV1Unavailable(true);
        }
      }

      // Firestore fallback when DATABASE_URL is absent
      if (!profile) {
        throw new Error('Sign in with an active workspace profile before saving.');
      }
      const fsStatus = targetStatus === 'PUBLISHED' ? 'published' : 'draft';
      const fsParsed = blogInputSchema.safeParse({
        title,
        excerpt: summary,
        content,
        tags: parsedTags,
        status: fsStatus,
      });
      if (!fsParsed.success) {
        const firstErr = Object.values(fsParsed.error.flatten().fieldErrors).flat()[0];
        throw new Error(firstErr || 'Please check article fields.');
      }
      const savedId = await saveBlog(profile, { id: blogId, ...fsParsed.data });
      return { routeKey: savedId, id: savedId, slug: slugifyTitle(title) };
    },
    onSuccess: (saved) => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['v1Blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Blog', blogId] });
      void queryClient.invalidateQueries({ queryKey: ['v1Blog', saved.slug] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['blog', saved.id] });
      navigate(`/blogs/${saved.routeKey}`);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to save article.'),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!blogId) return;
      if (!v1Unavailable && sessionUser) {
        try {
          await deleteV1Blog(blogId, csrfToken);
          return;
        } catch (err) {
          if (!(err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED')) {
            throw err;
          }
        }
      }
      await deleteBlog(blogId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['v1Blogs'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['blogs'] });
      navigate('/blogs');
    },
    onError: (err) => {
      setDeleteDialogOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to delete article.');
    },
  });

  const handlePublishSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate('PUBLISHED');
  };

  const isLoadingExisting =
    Boolean(blogId) &&
    (v1ExistingQuery.isLoading || (v1Unavailable && fsExistingQuery.isLoading));
  const loadError = v1ExistingQuery.error || fsExistingQuery.error;
  const readingMinutes = estimateReadingTimeMinutes(content);
  const existingRecord = v1ExistingQuery.data;
  const isNotAuthor = Boolean(
    existingRecord && sessionUser && existingRecord.authorId !== sessionUser.id,
  ) || Boolean(fsExistingQuery.data && firebaseUser && fsExistingQuery.data.authorId !== firebaseUser.uid);

  return (
    <AuthGate>
      <div className="max-w-6xl space-y-6 sm:space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Technical Publishing
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1">
              {blogId ? 'Edit Technical Article' : 'Write Technical Article'}
            </h2>
            <p className="text-xs text-[#A1A1AA] font-mono tabular-nums mt-1">
              {currentStatus === 'PUBLISHED' ? 'Published' : 'Draft'} · {readingMinutes} min read ·{' '}
              {content.length} chars
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1020] border border-white/10">
              <button
                type="button"
                aria-pressed={mode === 'write'}
                onClick={() => setMode('write')}
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors ${
                  mode === 'write'
                    ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                    : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                }`}
              >
                <PenLine className="h-3.5 w-3.5" />
                Write
              </button>
              <button
                type="button"
                aria-pressed={mode === 'split'}
                onClick={() => setMode('split')}
                className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors ${
                  mode === 'split'
                    ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                    : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                }`}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5" />
                Split
              </button>
              <button
                type="button"
                aria-pressed={mode === 'preview'}
                onClick={() => setMode('preview')}
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors ${
                  mode === 'preview'
                    ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                    : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Preview
              </button>
            </div>
          </div>
        </div>

        {isLoadingExisting ? (
          <LoadingState label="Loading article draft..." />
        ) : loadError ? (
          <ErrorState message={loadError.message} />
        ) : isNotAuthor ? (
          <Card className="space-y-4">
            <ErrorState message="Only the original author can edit or delete this article." />
            <Link to="/blogs">
              <Button variant="secondary" size="sm">
                Back to Blogs
              </Button>
            </Link>
          </Card>
        ) : (
          <Card className="bg-[#111827]/75 border-white/10">
            <form onSubmit={handlePublishSubmit} className="space-y-5">
              {error && <ErrorState message={error} />}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Article Title"
                  placeholder="Designing Idempotent WebSocket Event Streams"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
                <Input
                  label="URL Slug (optional — auto-generated from title)"
                  placeholder={title.trim() ? slugifyTitle(title) : 'designing-idempotent-streams'}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                  className="font-mono text-xs"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Article Summary"
                  placeholder="Concise summary shown in the technical blogs directory (min 10 chars)"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  required
                />
                <Input
                  label="Tags (comma separated, max 8)"
                  placeholder="TypeScript, PostgreSQL, Architecture"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                />
              </div>

              {parsedTags.length > 0 && (
                <p className="font-mono text-xs text-[#A1A1AA]">
                  Tags preview: <span className="text-[#4F8CFF]">{parsedTags.join(' · ')}</span>
                </p>
              )}

              <div
                className={
                  mode === 'split'
                    ? 'grid grid-cols-1 lg:grid-cols-2 gap-5 items-start'
                    : 'space-y-4'
                }
              >
                {(mode === 'write' || mode === 'split') && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                      <span className="text-xs font-medium text-[#FFFFFF]">Markdown Content</span>
                      <div
                        role="toolbar"
                        aria-label="Markdown formatting toolbar"
                        className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#0B1020] p-1"
                      >
                        <button
                          type="button"
                          title="Insert Heading"
                          aria-label="Insert Heading"
                          onClick={() => insertSnippet('## ', '', 'Section Heading')}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <Heading2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Bold"
                          aria-label="Bold"
                          onClick={() => insertSnippet('**', '**', 'bold text')}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <Bold className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Italic"
                          aria-label="Italic"
                          onClick={() => insertSnippet('*', '*', 'italic text')}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <Italic className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Bulleted List"
                          aria-label="Bulleted List"
                          onClick={() => insertSnippet('\n- ', '', 'List item')}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <List className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Code Block"
                          aria-label="Code Block"
                          onClick={() =>
                            insertSnippet(
                              '\n```typescript\n',
                              '\n```\n',
                              'export async function handler() {\n  return { ok: true };\n}',
                            )
                          }
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Insert Safe Link"
                          aria-label="Insert Safe Link"
                          onClick={() => {
                            setInsertKind('link');
                            setInsertError(null);
                          }}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Insert Image"
                          aria-label="Insert Image"
                          onClick={() => {
                            setInsertKind('image');
                            setInsertError(null);
                          }}
                          className="h-9 w-9 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer transition-colors"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <Textarea
                      ref={textareaRef}
                      aria-label="Markdown content"
                      rows={18}
                      placeholder={
                        '# Architecture Overview\n\nExplain constraints, benchmarks, and implementation details...\n\n```typescript\nconst queue = new Map<string, Promise<void>>();\n```'
                      }
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className="font-mono text-xs leading-relaxed"
                      required
                    />
                  </div>
                )}

                {(mode === 'preview' || mode === 'split') && (
                  <div className="rounded-xl border border-white/10 bg-[#0B1020]/90 p-5 sm:p-6 min-h-[420px] space-y-4">
                    <div className="border-b border-white/10 pb-3.5">
                      <p className="text-xs font-mono text-[#4F8CFF]">
                        Live sanitized preview
                      </p>
                      <h3 className="font-display text-2xl font-semibold text-[#FFFFFF] mt-1 break-words">
                        {title || 'Untitled Technical Article'}
                      </h3>
                      {summary && <p className="text-sm text-[#A1A1AA] mt-1">{summary}</p>}
                    </div>
                    {content.trim() ? (
                      <MarkdownRenderer content={content} />
                    ) : (
                      <p className="text-sm text-[#A1A1AA]">
                        Start writing Markdown to see headings, syntax-highlighted code blocks,
                        lists, links, and images rendered safely here.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={saveMutation.isPending}
                    onClick={() => saveMutation.mutate('DRAFT')}
                  >
                    {currentStatus === 'PUBLISHED' ? 'Revert to Draft' : 'Save Draft'}
                  </Button>
                  {blogId && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteDialogOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <Button type="button" variant="ghost" onClick={() => navigate('/blogs')}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="light" loading={saveMutation.isPending}>
                    {currentStatus === 'PUBLISHED' ? 'Update Published Article' : 'Publish Article'}
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        )}

        <Dialog
          open={Boolean(insertKind)}
          onClose={() => setInsertKind(null)}
          title={insertKind === 'image' ? 'Insert Markdown Image' : 'Insert Markdown Link'}
          description="Only https://, http://, or relative / URLs are permitted."
        >
          <form onSubmit={handleConfirmInsert} className="space-y-4">
            {insertError && <ErrorState message={insertError} />}
            <Input
              label={insertKind === 'image' ? 'Image Alt Text' : 'Link Label'}
              placeholder={
                insertKind === 'image'
                  ? 'Distributed queue latency chart'
                  : 'PostgreSQL Indexing Docs'
              }
              value={insertLabel}
              onChange={(e) => setInsertLabel(e.target.value)}
            />
            <Input
              label="URL"
              placeholder="https://example.com/diagram.png"
              value={insertUrl}
              onChange={(e) => setInsertUrl(e.target.value)}
              required
            />
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setInsertKind(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="light">
                Insert Markdown
              </Button>
            </div>
          </form>
        </Dialog>

        <Dialog
          open={deleteDialogOpen}
          onClose={() => setDeleteDialogOpen(false)}
          title="Delete this article?"
          description="This permanently removes the article and cannot be undone."
        >
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              Confirm Delete
            </Button>
          </div>
        </Dialog>
      </div>
    </AuthGate>
  );
}
