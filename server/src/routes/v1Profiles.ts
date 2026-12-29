import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  v1ProfileUpdateSchema,
  v1SkillInputSchema,
} from '../../../shared/src/validation.ts';
import {
  ImageValidationError,
  IntegrationUnconfiguredError,
  MAX_IMAGE_UPLOAD_BYTES,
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

export const imageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_UPLOAD_BYTES,
    files: 1,
  },
});

export function handleSingleImageUpload(fieldName: string) {
  const middleware = imageUploadMiddleware.single(fieldName);
  return (req: Request, res: Response, next: NextFunction): void => {
    middleware(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Image exceeds the maximum allowed size of 2 MB.',
            code: 'FILE_TOO_LARGE',
          });
          return;
        }
        res.status(400).json({
          error: err.message || 'Invalid file upload request.',
          code: 'UPLOAD_ERROR',
        });
        return;
      }
      if (err) {
        res.status(400).json({
          error: 'Invalid multipart upload payload.',
          code: 'UPLOAD_ERROR',
        });
        return;
      }
      next();
    });
  };
}

export interface V1ProfilesRouterOptions {
  authRepo: AuthRepository;
  portfolioRepo: PortfolioRepository;
  cloudinaryUploader?: CloudinaryUploader;
}

export function createV1ProfilesRouter(options: V1ProfilesRouterOptions): Router {
  const router = Router();
  const { authRepo, portfolioRepo } = options;
  const uploader = options.cloudinaryUploader ?? defaultCloudinaryUploader;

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

  // GET /api/v1/profiles/:identifier (public profile by userId or username)
  router.get(
    '/profiles/:identifier',
    ensureRepoReady,
    optionalAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const identifier = String(req.params['identifier'] || '').trim();
        if (!identifier) {
          res.status(400).json({ error: 'Profile identifier is required.', code: 'VALIDATION_ERROR' });
          return;
        }
        const profile = await portfolioRepo.getFullProfile(identifier, req.authUser?.id);
        if (!profile) {
          res.status(404).json({ error: 'Developer profile not found.', code: 'NOT_FOUND' });
          return;
        }
        res.json({ profile });
      } catch (err) {
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Get profile error:', err);
        res.status(500).json({ error: 'Failed to load developer profile.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PUT /api/v1/profiles/me (update authenticated user's own profile)
  router.put(
    '/profiles/me',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1ProfileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid profile fields.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const profile = await portfolioRepo.updateOwnProfile(req.authUser!.id, parsed.data);
        res.json({ profile });
      } catch (err) {
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        console.error('Update profile error:', err);
        res.status(500).json({ error: 'Failed to update profile.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PUT /api/v1/profiles/:userId (explicit ownership guard: blocks editing another user's profile)
  router.put(
    '/profiles/:userId',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const targetUserId = String(req.params['userId'] || '');
      if (targetUserId !== req.authUser!.id) {
        res.status(403).json({
          error: 'You are not authorized to edit another developer profile.',
          code: 'FORBIDDEN',
        });
        return;
      }

      const parsed = v1ProfileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid profile fields.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const profile = await portfolioRepo.updateOwnProfile(req.authUser!.id, parsed.data);
        res.json({ profile });
      } catch (err) {
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        console.error('Update profile by userId error:', err);
        res.status(500).json({ error: 'Failed to update profile.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/profiles/me/avatar (upload validated <= 2 MB image to Cloudinary & store in PostgreSQL)
  router.post(
    '/profiles/me/avatar',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    handleSingleImageUpload('image'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { mimeType } = validateImageUpload(req.file?.buffer);
        const asset = await uploader.uploadImage({
          buffer: req.file!.buffer,
          mimeType,
          folder: 'avatars',
          kind: 'avatar',
        });

        const profile = await portfolioRepo.updateOwnAvatar(req.authUser!.id, {
          avatarUrl: asset.url,
          avatarPublicId: asset.publicId,
        });

        res.json({ asset, profile });
      } catch (err) {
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
        console.error('Avatar upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to upload avatar.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  // POST /api/v1/profiles/me/skills (add skill)
  router.post(
    '/profiles/me/skills',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1SkillInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid skill details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const skills = await portfolioRepo.addUserSkill(req.authUser!.id, parsed.data);
        res.status(201).json({ skills });
      } catch (err) {
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        console.error('Add skill error:', err);
        res.status(500).json({ error: 'Failed to add skill.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // DELETE /api/v1/profiles/me/skills/:skillId (remove skill)
  router.delete(
    '/profiles/me/skills/:skillId',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const skillId = String(req.params['skillId'] || '');
        const skills = await portfolioRepo.removeUserSkill(req.authUser!.id, skillId);
        res.json({ skills });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        console.error('Remove skill error:', err);
        res.status(500).json({ error: 'Failed to remove skill.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/uploads/image (reusable standalone Cloudinary upload for new project creation before save)
  router.post(
    '/uploads/image',
    requireAuth,
    requireCsrf,
    handleSingleImageUpload('image'),
    async (req, res) => {
      try {
        const { mimeType } = validateImageUpload(req.file?.buffer);
        const kind = req.query['kind'] === 'avatar' ? 'avatar' : 'project';
        const asset = await uploader.uploadImage({
          buffer: req.file!.buffer,
          mimeType,
          folder: kind === 'avatar' ? 'avatars' : 'projects',
          kind,
        });
        res.status(201).json({ asset });
      } catch (err) {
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
        console.error('Image upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to upload image.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  return router;
}
