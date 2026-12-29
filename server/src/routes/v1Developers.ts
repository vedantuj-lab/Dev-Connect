import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { v1DeveloperDiscoveryQuerySchema } from '../../../shared/src/validation.ts';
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
import type { DiscoveryRepository } from '../repositories/discoveryRepository.ts';
import type { RealtimeNotificationHub } from '../socket/realtimeHub.ts';

export interface V1DevelopersRouterOptions {
  authRepo: AuthRepository;
  discoveryRepo: DiscoveryRepository;
  realtimeHub?: RealtimeNotificationHub;
}

const connectionRequestSchema = z.object({
  recipientId: z.string().trim().min(1, 'recipientId is required').max(120),
});

export function createV1DevelopersRouter(options: V1DevelopersRouterOptions): Router {
  const router = Router();
  const { authRepo, discoveryRepo, realtimeHub } = options;

  const requireAuth = createRequireAuth(authRepo);
  const optionalAuth = createOptionalAuth(authRepo);

  const ensureRepoReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!discoveryRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  // GET /api/v1/developers (paginated, DB-filtered search & sort)
  router.get(
    '/developers',
    ensureRepoReady,
    optionalAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1DeveloperDiscoveryQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid discovery query parameters.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const result = await discoveryRepo.searchDevelopers({
          q: parsed.data.q || undefined,
          skill: parsed.data.skill || undefined,
          location: parsed.data.location || undefined,
          interest: parsed.data.interest || undefined,
          openToWork: parsed.data.openToWork === 'true' ? true : undefined,
          sort: parsed.data.sort,
          page: parsed.data.page,
          limit: parsed.data.limit,
          viewerUserId: req.authUser?.id,
        });
        res.json(result);
      } catch (err) {
        console.error('Developer discovery error:', err);
        res.status(500).json({
          error: 'Failed to search developer directory.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  // GET /api/v1/developers/recommendations (authenticated explainable recommendations)
  router.get(
    '/developers/recommendations',
    requireAuth,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const rawLimit = Number(req.query['limit'] ?? 6);
      const limit = Number.isFinite(rawLimit) ? Math.min(12, Math.max(1, Math.trunc(rawLimit))) : 6;

      try {
        const recommendations = await discoveryRepo.getRecommendations(req.authUser!.id, limit);
        res.json({ recommendations });
      } catch (err) {
        console.error('Developer recommendations error:', err);
        res.status(500).json({
          error: 'Failed to compute developer recommendations.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  // POST /api/v1/connections/request (send connection request from discovery cards)
  router.post(
    '/connections/request',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = connectionRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid connection request.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const result = await discoveryRepo.sendConnectionRequest(
          req.authUser!.id,
          parsed.data.recipientId,
        );
        const { notification, ...responsePayload } = result;
        if (notification) {
          realtimeHub?.emitNotificationCreated(notification);
        }
        res.status(201).json(responsePayload);
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Send connection request error:', err);
        res.status(500).json({
          error: 'Failed to send connection request.',
          code: 'INTERNAL_ERROR',
        });
      }
    },
  );

  return router;
}
