import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  findUnsafeMarkdownUrls,
  v1BlogInputSchema,
} from '../../../shared/src/validation.ts';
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
import type { BlogRepository } from '../repositories/blogRepository.ts';

export interface V1BlogsRouterOptions {
  authRepo: AuthRepository;
  blogRepo: BlogRepository;
}

export function createV1BlogsRouter(options: V1BlogsRouterOptions): Router {
  const router = Router();
  const { authRepo, blogRepo } = options;

  const requireAuth = createRequireAuth(authRepo);
  const optionalAuth = createOptionalAuth(authRepo);

  const ensureRepoReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!blogRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  // GET /api/v1/blogs (public feed supports q/tag/authorId; mine=true requires auth)
  router.get('/blogs', ensureRepoReady, optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
      const tag = typeof req.query['tag'] === 'string' ? req.query['tag'] : undefined;
      const authorId =
        typeof req.query['authorId'] === 'string' ? req.query['authorId'] : undefined;
      const mine = req.query['mine'] === 'true';
      const statusParam = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
      const status =
        statusParam === 'DRAFT' || statusParam === 'PUBLISHED' ? statusParam : undefined;

      if (mine && !req.authUser) {
        res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
        return;
      }

      const blogs = await blogRepo.listBlogs({
        q,
        tag,
        authorId,
        mine,
        status,
        viewerUserId: req.authUser?.id,
      });
      res.json({ blogs });
    } catch (err) {
      console.error('List blogs error:', err);
      res.status(500).json({ error: 'Failed to load technical articles.', code: 'INTERNAL_ERROR' });
    }
  });

  // GET /api/v1/blogs/:idOrSlug (public for PUBLISHED; author-only for DRAFT)
  router.get(
    '/blogs/:idOrSlug',
    ensureRepoReady,
    optionalAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const blog = await blogRepo.getBlogByIdOrSlug(
          String(req.params['idOrSlug'] || ''),
          req.authUser?.id,
        );
        if (!blog) {
          res.status(404).json({ error: 'Article not found.', code: 'NOT_FOUND' });
          return;
        }
        res.json({ blog });
      } catch (err) {
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Get blog error:', err);
        res.status(500).json({ error: 'Failed to load technical article.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/blogs (create draft or published article)
  router.post(
    '/blogs',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1BlogInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid article details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const unsafeUrls = findUnsafeMarkdownUrls(parsed.data.content);
      if (unsafeUrls.length > 0) {
        res.status(400).json({
          error: `Unsafe URL detected in Markdown (${unsafeUrls[0]}). Only https://, http://, mailto:, and relative paths are allowed.`,
          code: 'UNSAFE_MARKDOWN_URL',
          details: { content: unsafeUrls.map((u) => `Unsafe URL rejected: ${u}`) },
        });
        return;
      }

      try {
        const blog = await blogRepo.createBlog(req.authUser!.id, parsed.data);
        res.status(201).json({ blog });
      } catch (err) {
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        console.error('Create blog error:', err);
        res.status(500).json({ error: 'Failed to save technical article.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PUT /api/v1/blogs/:id (edit draft or published article - author only)
  router.put(
    '/blogs/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1BlogInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid article details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const unsafeUrls = findUnsafeMarkdownUrls(parsed.data.content);
      if (unsafeUrls.length > 0) {
        res.status(400).json({
          error: `Unsafe URL detected in Markdown (${unsafeUrls[0]}). Only https://, http://, mailto:, and relative paths are allowed.`,
          code: 'UNSAFE_MARKDOWN_URL',
          details: { content: unsafeUrls.map((u) => `Unsafe URL rejected: ${u}`) },
        });
        return;
      }

      try {
        const blog = await blogRepo.updateBlog(
          String(req.params['id'] || ''),
          req.authUser!.id,
          parsed.data,
        );
        res.json({ blog });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        console.error('Update blog error:', err);
        res.status(500).json({ error: 'Failed to update technical article.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/blogs/:id/publish (publish or revert to draft - author only)
  router.patch(
    '/blogs/:id/publish',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const rawStatus = req.body?.status;
      const targetStatus: 'DRAFT' | 'PUBLISHED' =
        rawStatus === undefined ? 'PUBLISHED' : rawStatus;

      if (targetStatus !== 'DRAFT' && targetStatus !== 'PUBLISHED') {
        res.status(400).json({
          error: 'Field "status" must be "DRAFT" or "PUBLISHED".',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      try {
        const blog = await blogRepo.setBlogStatus(
          String(req.params['id'] || ''),
          req.authUser!.id,
          targetStatus,
        );
        res.json({ blog });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Publish blog error:', err);
        res.status(500).json({ error: 'Failed to update publication status.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // DELETE /api/v1/blogs/:id (delete article - author only)
  router.delete(
    '/blogs/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        await blogRepo.deleteBlog(String(req.params['id'] || ''), req.authUser!.id);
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
        console.error('Delete blog error:', err);
        res.status(500).json({ error: 'Failed to delete article.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  return router;
}
