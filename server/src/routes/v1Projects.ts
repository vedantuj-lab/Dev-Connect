import { Router, type NextFunction, type Request, type Response } from 'express';
import type { GitHubRepoSummary, ProjectStatus } from '../../../shared/src/types.ts';
import {
  githubImportInputSchema,
  v1ProjectInputSchema,
} from '../../../shared/src/validation.ts';
import {
  ImageValidationError,
  IntegrationUnconfiguredError,
  defaultCloudinaryUploader,
  validateImageUpload,
  type CloudinaryUploader,
} from '../lib/cloudinary.ts';
import {
  createOptionalAuth,
  createRequireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { requireCsrf } from '../middleware/csrf.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
} from '../repositories/authRepository.ts';
import type { PortfolioRepository } from '../repositories/portfolioRepository.ts';
import { handleSingleImageUpload } from './v1Profiles.ts';

const VALID_GITHUB_USERNAME = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export interface GitHubRepoFetcher {
  listRepositories(params: {
    accessToken?: string | null;
    username?: string | null;
  }): Promise<GitHubRepoSummary[]>;
}

const defaultGitHubRepoFetcher: GitHubRepoFetcher = {
  async listRepositories({ accessToken, username }) {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'DevConnect-Pro',
    };

    let targetUrl: string;
    if (username) {
      if (!VALID_GITHUB_USERNAME.test(username)) {
        throw new Error('Invalid GitHub username format.');
      }
      targetUrl = `https://api.github.com/users/${encodeURIComponent(
        username,
      )}/repos?type=owner&sort=updated&per_page=30`;
      if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
      }
    } else if (accessToken) {
      targetUrl =
        'https://api.github.com/user/repos?visibility=public&affiliation=owner&sort=updated&per_page=30';
      headers['Authorization'] = `Bearer ${accessToken}`;
    } else {
      throw new Error('Provide a public GitHub username or link your GitHub account first.');
    }

    const resp = await fetch(targetUrl, { headers });
    if (resp.status === 404) {
      throw new Error(`GitHub user "${username}" was not found.`);
    }
    if (!resp.ok) {
      throw new Error(`GitHub repository lookup failed (${resp.status}).`);
    }

    const raw = (await resp.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      description: string | null;
      html_url: string;
      homepage: string | null;
      topics?: string[];
      language: string | null;
      stargazers_count: number;
      updated_at: string;
      private: boolean;
    }>;

    return raw
      .filter((r) => !r.private)
      .map((r) => ({
        id: String(r.id),
        name: r.name,
        fullName: r.full_name,
        description: r.description,
        htmlUrl: r.html_url,
        homepage: r.homepage && r.homepage.trim() ? r.homepage : null,
        topics: Array.isArray(r.topics) ? r.topics : [],
        language: r.language,
        stargazersCount: r.stargazers_count ?? 0,
        updatedAt: r.updated_at,
        private: false,
      }));
  },
};

export interface V1ProjectsRouterOptions {
  authRepo: AuthRepository;
  portfolioRepo: PortfolioRepository;
  cloudinaryUploader?: CloudinaryUploader;
  githubRepoFetcher?: GitHubRepoFetcher;
}

export function createV1ProjectsRouter(options: V1ProjectsRouterOptions): Router {
  const router = Router();
  const { authRepo, portfolioRepo } = options;
  const uploader = options.cloudinaryUploader ?? defaultCloudinaryUploader;
  const repoFetcher = options.githubRepoFetcher ?? defaultGitHubRepoFetcher;

  const requireAuth = createRequireAuth(authRepo);
  const optionalAuth = createOptionalAuth(authRepo);

  const ensureRepoReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!portfolioRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  // GET /api/v1/projects (list & filter by technology, featured status, or owner)
  router.get('/projects', ensureRepoReady, optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const tech = typeof req.query['tech'] === 'string' ? req.query['tech'] : undefined;
      const featuredOnly = req.query['featured'] === 'true';
      const mine = req.query['mine'] === 'true';
      const ownerIdQuery =
        typeof req.query['ownerId'] === 'string' ? req.query['ownerId'] : undefined;
      const statusParam = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
      const validStatuses: ProjectStatus[] = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];
      const status =
        statusParam && validStatuses.includes(statusParam as ProjectStatus)
          ? (statusParam as ProjectStatus)
          : undefined;

      if (mine && !req.authUser) {
        res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
        return;
      }

      const projects = await portfolioRepo.listProjects({
        tech,
        featuredOnly,
        ownerId: mine ? req.authUser!.id : ownerIdQuery,
        status,
        viewerUserId: req.authUser?.id,
      });
      res.json({ projects });
    } catch (err) {
      console.error('List projects error:', err);
      res.status(500).json({ error: 'Failed to load projects.', code: 'INTERNAL_ERROR' });
    }
  });

  // GET /api/v1/github/repositories (fetch public GitHub repositories for import)
  router.get(
    '/github/repositories',
    requireAuth,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const requestedUsername =
          typeof req.query['username'] === 'string' ? req.query['username'].trim() : '';
        if (requestedUsername && !VALID_GITHUB_USERNAME.test(requestedUsername)) {
          res.status(400).json({
            error: 'Invalid GitHub username format.',
            code: 'VALIDATION_ERROR',
          });
          return;
        }

        const ghContext = await portfolioRepo.getUserGitHubContext(req.authUser!.id);
        const username = requestedUsername || ghContext.githubHandle || null;

        if (!username && !ghContext.accessToken) {
          res.status(400).json({
            error:
              'Enter a public GitHub username or link your GitHub account to retrieve repositories.',
            code: 'GITHUB_USERNAME_REQUIRED',
          });
          return;
        }

        const repositories = await repoFetcher.listRepositories({
          accessToken: ghContext.accessToken,
          username,
        });
        res.json({ repositories });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to fetch GitHub repositories.',
          code: 'GITHUB_FETCH_FAILED',
        });
      }
    },
  );

  // POST /api/v1/projects/import-github (creates editable DRAFT project, never auto-published)
  router.post(
    '/projects/import-github',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = githubImportInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid GitHub repository metadata.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const project = await portfolioRepo.importGitHubRepository(req.authUser!.id, parsed.data);
        res.status(201).json({ project });
      } catch (err) {
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        console.error('GitHub import error:', err);
        res.status(500).json({ error: 'Failed to import GitHub project.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // GET /api/v1/projects/:id (view single project)
  router.get('/projects/:id', ensureRepoReady, optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const project = await portfolioRepo.getProjectById(
        String(req.params['id'] || ''),
        req.authUser?.id,
      );
      if (!project) {
        res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
        return;
      }
      res.json({ project });
    } catch (err) {
      if (err instanceof ForbiddenError) {
        res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
        return;
      }
      console.error('Get project error:', err);
      res.status(500).json({ error: 'Failed to load project.', code: 'INTERNAL_ERROR' });
    }
  });

  // POST /api/v1/projects (create project)
  router.post(
    '/projects',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1ProjectInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid project details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const project = await portfolioRepo.createProject(req.authUser!.id, parsed.data);
        res.status(201).json({ project });
      } catch (err) {
        console.error('Create project error:', err);
        res.status(500).json({ error: 'Failed to create project.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PUT /api/v1/projects/:id (edit project - owner only)
  router.put(
    '/projects/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1ProjectInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid project details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const project = await portfolioRepo.updateProject(
          String(req.params['id'] || ''),
          req.authUser!.id,
          parsed.data,
        );
        res.json({ project });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Update project error:', err);
        res.status(500).json({ error: 'Failed to update project.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/projects/:id/feature (feature/unfeature project - owner only)
  router.patch(
    '/projects/:id/feature',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const featured = req.body?.featured;
      if (typeof featured !== 'boolean') {
        res.status(400).json({
          error: 'Field "featured" must be a boolean.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      try {
        const project = await portfolioRepo.setProjectFeatured(
          String(req.params['id'] || ''),
          req.authUser!.id,
          featured,
        );
        res.json({ project });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Feature project error:', err);
        res.status(500).json({ error: 'Failed to update featured status.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/projects/:id/image (upload validated <= 2 MB project image & persist Cloudinary reference)
  router.post(
    '/projects/:id/image',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    handleSingleImageUpload('image'),
    async (req: AuthenticatedRequest, res) => {
      const projectId = String(req.params['id'] || '');
      try {
        const existing = await portfolioRepo.getProjectById(projectId, req.authUser!.id);
        if (!existing) {
          res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
          return;
        }
        if (existing.ownerId !== req.authUser!.id) {
          res.status(403).json({
            error: 'You can only upload images to projects that you own.',
            code: 'FORBIDDEN',
          });
          return;
        }

        const { mimeType } = validateImageUpload(req.file?.buffer);
        const asset = await uploader.uploadImage({
          buffer: req.file!.buffer,
          mimeType,
          folder: 'projects',
          kind: 'project',
        });

        const project = await portfolioRepo.updateProjectImage(projectId, req.authUser!.id, {
          imageUrl: asset.url,
          imagePublicId: asset.publicId,
        });
        res.json({ asset, project });
      } catch (err) {
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        if (err instanceof ImageValidationError) {
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof IntegrationUnconfiguredError) {
          res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
            missingEnvVars: err.missingEnvVars,
          });
          return;
        }
        console.error('Project image upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to upload project image.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  // DELETE /api/v1/projects/:id (delete project - owner only)
  router.delete(
    '/projects/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        await portfolioRepo.deleteProject(String(req.params['id'] || ''), req.authUser!.id);
        res.json({ ok: true });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Delete project error:', err);
        res.status(500).json({ error: 'Failed to delete project.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  return router;
}
