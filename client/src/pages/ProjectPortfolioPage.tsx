import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ExternalLink,
  GitBranch,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type {
  GitHubRepoSummary,
  PortfolioProjectRecord,
  ProjectStatus,
} from '../../../shared/src/types.ts';
import {
  FIELD_LIMITS,
  projectInputSchema,
  v1ProjectInputSchema,
} from '../../../shared/src/validation.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { Input, Select, Textarea } from '../components/ui/Input.tsx';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import {
  ApiClientError,
  createV1Project,
  deleteV1Project,
  fetchGitHubRepositories,
  importGitHubRepositoryAsDraft,
  listV1Projects,
  toggleV1ProjectFeatured,
  updateV1Project,
  uploadV1Image,
} from '../lib/apiClient.ts';
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

function safeUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function ProjectPortfolioPage() {
  const { firebaseUser, sessionUser, csrfToken, profile } = useAuthStore();
  const [filter, setFilter] = useState<'all' | 'featured' | 'mine' | 'drafts'>('all');
  const [selectedTech, setSelectedTech] = useState<string>('');
  const [techSearch, setTechSearch] = useState<string>('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePublicId, setImagePublicId] = useState('');
  const [techStackText, setTechStackText] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('PUBLISHED');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [featured, setFeatured] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);

  // GitHub import dialog state
  const [importOpen, setImportOpen] = useState(false);
  const [ghLookupUsername, setGhLookupUsername] = useState(sessionUser?.githubHandle || '');
  const [ghRepos, setGhRepos] = useState<GitHubRepoSummary[]>([]);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);

  const [v1Unavailable, setV1Unavailable] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteTargetProject, setDeleteTargetProject] = useState<PortfolioProjectRecord | null>(
    null,
  );

  const v1ProjectsQuery = useQuery({
    queryKey: ['v1Projects', sessionUser?.id],
    queryFn: async () => {
      try {
        const res = await listV1Projects();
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

  const fsProjectsQuery = useQuery({
    queryKey: ['projects', firebaseUser?.uid],
    queryFn: () => listProjects(firebaseUser?.uid),
    enabled: v1Unavailable || (!sessionUser && Boolean(firebaseUser)),
  });

  const resetForm = () => {
    setEditingProjectId(null);
    setTitle('');
    setSummary('');
    setDescription('');
    setRepositoryUrl('');
    setLiveUrl('');
    setImageUrl('');
    setImagePublicId('');
    setTechStackText('');
    setStatus('PUBLISHED');
    setVisibility('PUBLIC');
    setFeatured(false);
    setFormError(null);
    setImageError(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (project: PortfolioProjectRecord) => {
    setEditingProjectId(project.id);
    setTitle(project.title);
    setSummary(project.summary);
    setDescription(project.description || '');
    setRepositoryUrl(project.repositoryUrl || '');
    setLiveUrl(project.liveUrl || '');
    setImageUrl(project.imageUrl || '');
    setImagePublicId(project.imagePublicId || '');
    setTechStackText(project.techStack.join(', '));
    setStatus(project.status);
    setVisibility(project.visibility);
    setFeatured(project.featured);
    setFormError(null);
    setImageError(null);
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const techStack = techStackText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (sessionUser && !v1Unavailable) {
        const parsed = v1ProjectInputSchema.safeParse({
          title,
          summary,
          description,
          repositoryUrl,
          liveUrl,
          imageUrl,
          imagePublicId,
          techStack,
          status,
          visibility,
          featured,
        });
        if (!parsed.success) {
          const firstErr = Object.values(parsed.error.flatten().fieldErrors).flat()[0];
          throw new Error(firstErr || 'Please check your project details.');
        }

        if (editingProjectId) {
          return updateV1Project(editingProjectId, parsed.data, csrfToken);
        }
        return createV1Project(parsed.data, csrfToken);
      }

      if (!firebaseUser || !profile) {
        throw new Error('Sign in to add or edit portfolio projects.');
      }

      const parsedFs = projectInputSchema.safeParse({
        title,
        summary,
        description,
        repositoryUrl,
        liveUrl,
        techStack,
        status,
        visibility: visibility === 'PRIVATE' ? 'private' : 'public',
        featured,
      });
      if (!parsedFs.success) {
        const firstErr = Object.values(parsedFs.error.flatten().fieldErrors).flat()[0];
        throw new Error(firstErr || 'Please check your project details.');
      }

      if (editingProjectId) {
        await updateProject(editingProjectId, parsedFs.data);
      } else {
        await createProject(firebaseUser.uid, profile.displayName, parsedFs.data);
      }
      return null;
    },
    onSuccess: () => {
      const wasEditing = Boolean(editingProjectId);
      resetForm();
      setDialogOpen(false);
      setActionError(null);
      setActionSuccess(wasEditing ? 'Project updated.' : 'Project added to portfolio.');
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to save project.'),
  });

  const featureMutation = useMutation({
    mutationFn: ({ id, nextFeatured }: { id: string; nextFeatured: boolean }) =>
      toggleV1ProjectFeatured(id, nextFeatured, csrfToken),
    onSuccess: (updated) => {
      setActionError(null);
      setActionSuccess(
        updated.featured
          ? `"${updated.title}" featured on your profile.`
          : `"${updated.title}" removed from featured projects.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
    },
    onError: (err) =>
      setActionError(err instanceof Error ? err.message : 'Failed to update featured status.'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (sessionUser && !v1Unavailable) {
        await deleteV1Project(id, csrfToken);
      } else {
        await deleteProject(id);
      }
    },
    onSuccess: () => {
      const titleLabel = deleteTargetProject?.title;
      setDeleteTargetProject(null);
      setActionError(null);
      setActionSuccess(titleLabel ? `"${titleLabel}" removed.` : 'Project removed.');
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setDeleteTargetProject(null);
      setActionError(err instanceof Error ? err.message : 'Failed to delete project.');
    },
  });

  const importDraftMutation = useMutation({
    mutationFn: (repo: GitHubRepoSummary) => importGitHubRepositoryAsDraft(repo, csrfToken),
    onSuccess: (importedProject) => {
      setImportOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      // Open imported draft immediately in the editor so user can customize before publishing
      openEditDialog(importedProject);
    },
    onError: (err) => setGhError(err instanceof Error ? err.message : 'Failed to import repo.'),
  });

  const handleLoadGitHubRepos = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setGhError(null);
    setGhLoading(true);
    try {
      const repos = await fetchGitHubRepositories(ghLookupUsername);
      setGhRepos(repos);
      if (repos.length === 0) {
        setGhError('No public repositories found for that GitHub account.');
      }
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Unable to fetch GitHub repositories.');
    } finally {
      setGhLoading(false);
    }
  };

  const handleProjectImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError(null);

    if (file.size > FIELD_LIMITS.maxUploadBytes) {
      setImageError('Project image exceeds the 2 MB maximum file size.');
      return;
    }

    setImageUploading(true);
    try {
      const asset = await uploadV1Image(file, 'project', csrfToken);
      setImageUrl(asset.url);
      setImagePublicId(asset.publicId);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setImageUploading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  };

  // Normalize unified display list from PostgreSQL v1 projects or Firestore fallback
  const unifiedProjects: PortfolioProjectRecord[] =
    v1ProjectsQuery.data && !v1Unavailable
      ? v1ProjectsQuery.data
      : (fsProjectsQuery.data ?? []).map((p) => ({
          id: p.id,
          ownerId: p.ownerId,
          ownerUsername: p.ownerId,
          ownerDisplayName: p.ownerName,
          title: p.title,
          slug: p.id,
          summary: p.summary,
          description: p.description ?? null,
          repositoryUrl: p.repositoryUrl ?? null,
          liveUrl: p.liveUrl ?? null,
          imageUrl: p.imageUrl ?? null,
          imagePublicId: p.imagePublicId ?? null,
          techStack: p.techStack,
          status: p.status ?? 'PUBLISHED',
          visibility: p.visibility === 'private' ? 'PRIVATE' : 'PUBLIC',
          featured: p.featured,
          githubRepoId: null,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }));

  const currentUserId = sessionUser?.id || firebaseUser?.uid;

  // Extract unique technologies for interactive filtering
  const availableTechs = Array.from(
    new Set(unifiedProjects.flatMap((p) => p.techStack)),
  ).slice(0, 12);

  const activeTechFilter = (techSearch.trim() || selectedTech).toLowerCase();

  const filtered = unifiedProjects.filter((p) => {
    if (filter === 'featured' && !p.featured) return false;
    if (filter === 'mine' && p.ownerId !== currentUserId) return false;
    if (filter === 'drafts' && (p.ownerId !== currentUserId || p.status !== 'DRAFT')) return false;
    if (activeTechFilter) {
      return p.techStack.some((t) => t.toLowerCase().includes(activeTechFilter));
    }
    return true;
  });

  const canModify = Boolean(sessionUser || firebaseUser);
  const isLoading = v1ProjectsQuery.isLoading || (v1Unavailable && fsProjectsQuery.isLoading);
  const queryError =
    (!v1Unavailable && v1ProjectsQuery.error) || (v1Unavailable && fsProjectsQuery.error);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
            Engineering Showcase
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1">
            Project Portfolio
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Document shipped software systems with case studies, stacks, optimized imagery, and GitHub imports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {sessionUser && !v1Unavailable && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setGhError(null);
                setImportOpen(true);
              }}
            >
              <GitBranch className="h-4 w-4" />
              Import from GitHub
            </Button>
          )}
          {canModify ? (
            <Button variant="light" size="sm" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" />
              Add Project
            </Button>
          ) : (
            <Link to="/login">
              <Button variant="secondary" size="sm">
                Sign in to Add Project
              </Button>
            </Link>
          )}
        </div>
      </div>

      {actionSuccess && (
        <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
      )}
      {actionError && <ErrorState message={actionError} />}

      {/* Filters & Technology Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter projects"
          className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1020] border border-white/10 max-w-full overflow-x-auto"
        >
          {(['all', 'featured', 'mine', 'drafts'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={filter === tab}
              onClick={() => setFilter(tab)}
              className={`min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                filter === tab
                  ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                  : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
              }`}
            >
              {tab === 'all'
                ? 'All Projects'
                : tab === 'featured'
                  ? 'Featured'
                  : tab === 'mine'
                    ? 'My Projects'
                    : 'Drafts'}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="h-4 w-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Filter projects by technology"
            placeholder="Filter by technology (e.g., PostgreSQL)..."
            value={techSearch}
            onChange={(e) => {
              setTechSearch(e.target.value);
              if (e.target.value) setSelectedTech('');
            }}
            className="w-full min-h-[40px] rounded-lg bg-[#0B1020]/90 border border-white/10 pl-9 pr-3 py-2 text-xs text-[#FFFFFF] placeholder:text-[#A1A1AA]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/80"
          />
        </div>
      </div>

      {availableTechs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={!selectedTech && !techSearch}
            onClick={() => {
              setSelectedTech('');
              setTechSearch('');
            }}
            className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] ${
              !selectedTech && !techSearch
                ? 'bg-[#4F8CFF]/15 border-[#4F8CFF]/60 text-[#FFFFFF]'
                : 'bg-[#0B1020]/85 border-white/10 text-[#A1A1AA] hover:border-white/25 hover:text-[#FFFFFF]'
            }`}
          >
            All Tech
          </button>
          {availableTechs.map((tech) => (
            <button
              key={tech}
              type="button"
              aria-pressed={selectedTech === tech}
              onClick={() => {
                setSelectedTech(selectedTech === tech ? '' : tech);
                setTechSearch('');
              }}
              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] ${
                selectedTech === tech
                  ? 'bg-[#4F8CFF]/15 border-[#4F8CFF]/60 text-[#FFFFFF]'
                  : 'bg-[#0B1020]/85 border-white/10 text-[#A1A1AA] hover:border-white/25 hover:text-[#FFFFFF]'
              }`}
            >
              {tech}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <LoadingState variant="cards" label="Loading portfolio projects..." />
      ) : queryError ? (
        <ErrorState
          message={queryError.message}
          onRetry={() => v1ProjectsQuery.refetch()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No portfolio projects found"
          description="Add a new project, clear your technology filter, or import a public GitHub repository as a draft."
          action={
            canModify ? (
              <Button variant="light" onClick={openCreateDialog}>
                Create First Project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filtered.map((project) => {
            const isOwner = project.ownerId === currentUserId;
            const repoHref = safeUrl(project.repositoryUrl);
            const liveHref = safeUrl(project.liveUrl);

            return (
              <Card
                key={project.id}
                className="glass-interactive group flex flex-col justify-between gap-4 overflow-hidden p-0 sm:p-0 min-w-0"
              >
                <div>
                  {project.imageUrl && (
                    <Link
                      to={`/projects/${project.id}`}
                      className="block overflow-hidden border-b border-white/10"
                    >
                      <img
                        src={project.imageUrl}
                        alt={project.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-44 w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    </Link>
                  )}

                  <div className="p-5 sm:p-6 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={`/projects/${project.id}`}
                          className="font-display text-lg font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors break-words"
                        >
                          {project.title}
                        </Link>
                        <p className="text-xs text-[#A1A1AA] mt-0.5">
                          <Link
                            to={`/developers/${project.ownerUsername}`}
                            className="hover:text-[#FFFFFF] transition-colors"
                          >
                            {project.ownerDisplayName}
                          </Link>
                          {' · '}
                          <span className="capitalize">{project.status.toLowerCase()}</span>
                          {' · '}
                          <span className="capitalize">{project.visibility.toLowerCase()}</span>
                          {project.featured && (
                            <>
                              {' · '}
                              <span className="text-[#8B5CF6] font-medium">Featured</span>
                            </>
                          )}
                        </p>
                      </div>

                      {isOwner && (
                        <div className="flex items-center gap-1 shrink-0">
                          {sessionUser && !v1Unavailable && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  featureMutation.mutate({
                                    id: project.id,
                                    nextFeatured: !project.featured,
                                  })
                                }
                                aria-label={
                                  project.featured
                                    ? `Unfeature ${project.title}`
                                    : `Feature ${project.title}`
                                }
                                className="h-10 w-10 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#8B5CF6] hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                              >
                                <Star
                                  className={`h-4 w-4 ${
                                    project.featured ? 'fill-[#8B5CF6] text-[#8B5CF6]' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditDialog(project)}
                                aria-label={`Edit ${project.title}`}
                                className="h-10 w-10 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#4F8CFF] hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTargetProject(project)}
                            aria-label={`Delete ${project.title}`}
                            className="h-10 w-10 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-red-400 hover:bg-red-950/35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-sm text-[#A1A1AA] leading-relaxed break-words">
                      {project.summary}
                    </p>

                    {project.techStack.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {project.techStack.map((tech) => (
                          <span
                            key={tech}
                            className="rounded-md border border-white/10 bg-[#0B1020] px-2.5 py-0.5 font-mono text-[11px] text-[#FFFFFF]/90"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 sm:px-6 py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {repoHref && (
                      <a
                        href={repoHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0B1020] px-2.5 py-1 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                      >
                        GitHub Repo <ExternalLink className="h-3 w-3 opacity-75" />
                      </a>
                    )}
                    {liveHref && (
                      <a
                        href={liveHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 px-2.5 py-1 font-medium text-[#FFFFFF] hover:border-[#8B5CF6] transition-colors"
                      >
                        Live Demo <ExternalLink className="h-3 w-3 opacity-75" />
                      </a>
                    )}
                  </div>
                  {!v1Unavailable && (
                    <Link
                      to={`/projects/${project.id}`}
                      className="text-[#4F8CFF] hover:text-[#FFFFFF] font-medium transition-colors"
                    >
                      Project Details →
                    </Link>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editingProjectId ? 'Edit Portfolio Project' : 'Add Portfolio Project'}
        description="Document technical architecture, stack, Cloudinary cover image, and repository links."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && <ErrorState message={formError} />}
          <Input
            label="Project Title"
            placeholder="Distributed Rate Limiter"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Textarea
            label="Summary"
            rows={2}
            placeholder="Short overview shown on portfolio cards."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
          <Textarea
            label="Full Description & Architecture Notes"
            rows={4}
            placeholder="Explain design decisions, benchmarks, failure handling, and scaling outcomes."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Technology Stack (comma separated)"
            placeholder="TypeScript, Node.js, Redis, PostgreSQL"
            value={techStackText}
            onChange={(e) => setTechStackText(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="GitHub Repository URL"
              placeholder="https://github.com/org/repo"
              value={repositoryUrl}
              onChange={(e) => setRepositoryUrl(e.target.value)}
            />
            <Input
              label="Live Demo URL"
              placeholder="https://app.example.dev"
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
            />
          </div>

          {sessionUser && !v1Unavailable && (
            <div className="space-y-2 p-3.5 rounded-xl bg-[#0B1020]/90 border border-white/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[#FFFFFF]">Project Cover Image</p>
                  <p className="text-xs text-[#A1A1AA]">
                    PNG, JPEG, WebP, or GIF up to 2 MB (optimized via Cloudinary)
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-[#111827] border border-white/15 text-[#FFFFFF] hover:border-[#4F8CFF]/60 cursor-pointer shrink-0 transition-colors">
                  <Upload className="h-3.5 w-3.5" />
                  {imageUploading ? 'Uploading...' : 'Upload Image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleProjectImageSelect}
                    disabled={imageUploading}
                    className="sr-only"
                  />
                </label>
              </div>
              {imageError && <p className="text-xs text-red-400">{imageError}</p>}
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt="Uploaded project preview"
                  referrerPolicy="no-referrer"
                  className="h-28 w-full object-cover rounded-lg border border-white/10"
                />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <Select
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-[#FFFFFF]">Visibility</span>
              <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[#0B1020] border border-white/10 w-fit">
                <button
                  type="button"
                  aria-pressed={visibility === 'PUBLIC'}
                  onClick={() => setVisibility('PUBLIC')}
                  className={`min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                    visibility === 'PUBLIC'
                      ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                  }`}
                >
                  Public
                </button>
                <button
                  type="button"
                  aria-pressed={visibility === 'PRIVATE'}
                  onClick={() => setVisibility('PRIVATE')}
                  className={`min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                    visibility === 'PRIVATE'
                      ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                  }`}
                >
                  Private
                </button>
              </div>
            </div>
          </div>

          <label className="min-h-[40px] flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer">
            <input
              type="checkbox"
              checked={featured}
              onChange={(e) => setFeatured(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#0B1020] accent-[#4F8CFF]"
            />
            Feature this project on my profile
          </label>

          <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="light" loading={saveMutation.isPending}>
              {editingProjectId ? 'Save Changes' : status === 'DRAFT' ? 'Save Draft' : 'Publish Project'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* GitHub Project Import Dialog */}
      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Public GitHub Repository"
        description="Imported repositories are saved as editable Draft projects and are never automatically published."
      >
        <div className="space-y-4">
          <form onSubmit={handleLoadGitHubRepos} className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <Input
                label="GitHub Username"
                placeholder={sessionUser?.githubHandle || 'octocat'}
                value={ghLookupUsername}
                onChange={(e) => setGhLookupUsername(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" loading={ghLoading}>
              Fetch Repos
            </Button>
          </form>

          {ghError && <ErrorState message={ghError} />}

          {ghRepos.length > 0 && (
            <div className="max-h-72 overflow-y-auto divide-y divide-white/10 border border-white/10 rounded-xl bg-[#0B1020]/90">
              {ghRepos.map((repo) => (
                <div
                  key={repo.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[#FFFFFF] truncate">{repo.fullName}</p>
                    <p className="text-xs text-[#A1A1AA] line-clamp-2">
                      {repo.description || 'No GitHub description provided.'}
                    </p>
                    <p className="font-mono text-xs text-[#A1A1AA]/80">
                      {[repo.language, ...repo.topics.slice(0, 3)].filter(Boolean).join(' · ') ||
                        'Public repository'}{' '}
                      · ★ {repo.stargazersCount}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="light"
                    loading={importDraftMutation.isPending}
                    onClick={() => importDraftMutation.mutate(repo)}
                  >
                    Import Draft
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>

      {/* Delete Project Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTargetProject)}
        onClose={() => setDeleteTargetProject(null)}
        title={`Delete ${deleteTargetProject?.title || 'project'}?`}
        description="This permanently removes the project from your portfolio and cannot be undone."
      >
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={() => setDeleteTargetProject(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={deleteMutation.isPending}
            onClick={() => deleteTargetProject && deleteMutation.mutate(deleteTargetProject.id)}
          >
            Confirm Delete
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
