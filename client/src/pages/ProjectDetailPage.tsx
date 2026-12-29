import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Github, Globe, Pencil, Star, Trash2, Upload } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ProjectStatus } from '../../../shared/src/types.ts';
import { FIELD_LIMITS, v1ProjectInputSchema } from '../../../shared/src/validation.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { Input, Select, Textarea } from '../components/ui/Input.tsx';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import {
  deleteV1Project,
  fetchV1Project,
  toggleV1ProjectFeatured,
  updateV1Project,
  uploadV1ProjectImage,
} from '../lib/apiClient.ts';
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

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { sessionUser, csrfToken } = useAuthStore();

  const [editOpen, setEditOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [techStackText, setTechStackText] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('PUBLISHED');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [featured, setFeatured] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const projectQuery = useQuery({
    queryKey: ['v1Project', id],
    queryFn: () => fetchV1Project(id!),
    enabled: Boolean(id),
    retry: false,
  });

  const project = projectQuery.data;
  const isOwner = Boolean(sessionUser && project && sessionUser.id === project.ownerId);

  const openEditor = () => {
    if (!project) return;
    setTitle(project.title);
    setSummary(project.summary);
    setDescription(project.description || '');
    setRepositoryUrl(project.repositoryUrl || '');
    setLiveUrl(project.liveUrl || '');
    setTechStackText(project.techStack.join(', '));
    setStatus(project.status);
    setVisibility(project.visibility);
    setFeatured(project.featured);
    setFormError(null);
    setEditOpen(true);
  };

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!project) throw new Error('Project not loaded.');
      const techStack = techStackText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const parsed = v1ProjectInputSchema.safeParse({
        title,
        summary,
        description,
        repositoryUrl,
        liveUrl,
        imageUrl: project.imageUrl || '',
        imagePublicId: project.imagePublicId || '',
        techStack,
        status,
        visibility,
        featured,
      });

      if (!parsed.success) {
        const firstErr = Object.values(parsed.error.flatten().fieldErrors).flat()[0];
        throw new Error(firstErr || 'Please check your project details.');
      }

      return updateV1Project(project.id, parsed.data, csrfToken);
    },
    onSuccess: () => {
      setEditOpen(false);
      setFormError(null);
      setActionError(null);
      setActionSuccess('Project details saved.');
      void queryClient.invalidateQueries({ queryKey: ['v1Project', id] });
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to update project.'),
  });

  const featureMutation = useMutation({
    mutationFn: async () => {
      if (!project) throw new Error('Project not found.');
      return toggleV1ProjectFeatured(project.id, !project.featured, csrfToken);
    },
    onSuccess: (updated) => {
      setActionError(null);
      setActionSuccess(
        updated.featured ? 'Project featured on your profile.' : 'Project removed from featured.',
      );
      void queryClient.invalidateQueries({ queryKey: ['v1Project', id] });
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Failed to update featured status.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => deleteV1Project(project!.id, csrfToken),
    onSuccess: () => {
      setConfirmDeleteOpen(false);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      navigate('/portfolio');
    },
    onError: (err) => {
      setConfirmDeleteOpen(false);
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Failed to delete project.');
    },
  });

  const imageMutation = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > FIELD_LIMITS.maxUploadBytes) {
        throw new Error('Project image exceeds the 2 MB maximum file size.');
      }
      return uploadV1ProjectImage(project!.id, file, csrfToken);
    },
    onSuccess: () => {
      setUploadError(null);
      setActionError(null);
      setActionSuccess('Project cover image uploaded.');
      void queryClient.invalidateQueries({ queryKey: ['v1Project', id] });
      void queryClient.invalidateQueries({ queryKey: ['v1Projects'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
    },
    onError: (err) => setUploadError(err instanceof Error ? err.message : 'Image upload failed.'),
  });

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    imageMutation.mutate(file);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    updateMutation.mutate();
  };

  if (projectQuery.isLoading) {
    return <LoadingState label="Loading project showcase..." />;
  }

  if (projectQuery.error) {
    return (
      <div className="space-y-4">
        <Link
          to="/portfolio"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Portfolio
        </Link>
        <ErrorState message={projectQuery.error.message} />
      </div>
    );
  }

  if (!project) {
    return (
      <EmptyState
        title="Project not found"
        description="This project may have been removed or set to private."
        action={
          <Link to="/portfolio">
            <Button variant="secondary">Return to Portfolio</Button>
          </Link>
        }
      />
    );
  }

  const repoHref = safeUrl(project.repositoryUrl);
  const liveHref = safeUrl(project.liveUrl);

  return (
    <div className="max-w-4xl space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/portfolio"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Project Portfolio
        </Link>

        {isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={featureMutation.isPending}
              onClick={() => featureMutation.mutate()}
            >
              <Star
                className={`h-3.5 w-3.5 ${project.featured ? 'fill-[#8B5CF6] text-[#8B5CF6]' : ''}`}
              />
              {project.featured ? 'Featured' : 'Feature Project'}
            </Button>
            <Button variant="secondary" size="sm" onClick={openEditor}>
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteMutation.isPending}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          </div>
        )}
      </div>

      {actionSuccess && (
        <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
      )}
      {actionError && <ErrorState message={actionError} />}
      {uploadError && <ErrorState message={uploadError} />}

      <Card className="overflow-hidden p-0 sm:p-0 bg-[#111827]/75 border-white/10">
        {project.imageUrl ? (
          <img
            src={project.imageUrl}
            alt={project.title}
            referrerPolicy="no-referrer"
            decoding="async"
            className="w-full max-h-[380px] object-cover border-b border-white/10"
          />
        ) : (
          <div
            className="w-full h-40 border-b border-white/10 flex flex-col justify-end p-6 sm:p-8"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 70% 80% at 15% 10%, rgba(79,140,255,0.16), transparent 65%), radial-gradient(ellipse 50% 60% at 85% 90%, rgba(139,92,246,0.14), transparent 60%), linear-gradient(180deg, #111827 0%, #0B1020 100%)',
            }}
          >
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Architecture & Case Study
            </p>
          </div>
        )}

        <div className="p-6 sm:p-8 space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
              <Link
                to={`/developers/${project.ownerUsername}`}
                className="text-[#4F8CFF] hover:text-[#FFFFFF] font-medium transition-colors"
              >
                {project.ownerDisplayName} (@{project.ownerUsername})
              </Link>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{project.status.toLowerCase()}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{project.visibility.toLowerCase()}</span>
              {project.featured && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#8B5CF6] font-medium">Featured</span>
                </>
              )}
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF]">
              {project.title}
            </h1>
            <p className="text-base text-[#A1A1AA] leading-relaxed">{project.summary}</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/10">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#A1A1AA]">Technology Stack</p>
              <div className="flex flex-wrap gap-1.5">
                {project.techStack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-md border border-white/10 bg-[#0B1020] px-2.5 py-1 font-mono text-xs text-[#FFFFFF]"
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {repoHref && (
                <a href={repoHref} target="_blank" rel="noreferrer">
                  <Button variant="secondary" size="sm">
                    <Github className="h-3.5 w-3.5" />
                    GitHub Repo
                    <ExternalLink className="h-3 w-3" />
                  </Button>
                </a>
              )}
              {liveHref && (
                <a href={liveHref} target="_blank" rel="noreferrer">
                  <Button variant="light" size="sm">
                    <Globe className="h-3.5 w-3.5" />
                    Live Demo
                    <ExternalLink className="h-3 w-3" />
                  </Button>
                </a>
              )}
              {isOwner && (
                <label className="inline-flex items-center justify-center gap-2 rounded-lg font-medium text-xs px-3.5 py-2 bg-[#0B1020] border border-white/15 text-[#FFFFFF] hover:border-[#4F8CFF]/60 transition-colors cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  {imageMutation.isPending ? 'Uploading...' : 'Upload Image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleImageUpload}
                    disabled={imageMutation.isPending}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          </div>

          {project.description && (
            <div className="pt-5 border-t border-white/10 space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#FFFFFF]">
                Engineering Overview
              </h2>
              <div className="text-sm text-[#A1A1AA] leading-relaxed whitespace-pre-line">
                {project.description}
              </div>
            </div>
          )}
        </div>
      </Card>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Project"
        description="Update project details, status, links, and featured visibility."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && <ErrorState message={formError} />}
          <Input
            label="Project Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Textarea
            label="Summary"
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
          <Textarea
            label="Full Description"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Technology Stack (comma separated)"
            value={techStackText}
            onChange={(e) => setTechStackText(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="GitHub Repository URL"
              value={repositoryUrl}
              onChange={(e) => setRepositoryUrl(e.target.value)}
            />
            <Input
              label="Live Demo URL"
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
            <Select
              label="Visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')}
            >
              <option value="PUBLIC">Public</option>
              <option value="PRIVATE">Private</option>
            </Select>
          </div>
          <label className="min-h-[40px] flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer">
            <input
              type="checkbox"
              checked={featured}
              onChange={(e) => setFeatured(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#0B1020] accent-[#4F8CFF]"
            />
            Feature on developer profile
          </label>
          <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="light" loading={updateMutation.isPending}>
              Save Project
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={`Delete ${project.title}?`}
        description="This permanently removes this project from your portfolio and cannot be undone."
      >
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={() => setConfirmDeleteOpen(false)}>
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
  );
}
