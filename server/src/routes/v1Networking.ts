import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { v1EndorsementInputSchema } from '../../../shared/src/validation.ts';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { requireCsrf } from '../middleware/csrf.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
} from '../repositories/authRepository.ts';
import {
  BadRequestError,
  type NetworkRepository,
} from '../repositories/networkRepository.ts';
import type { RealtimeNotificationHub } from '../socket/realtimeHub.ts';

export interface V1NetworkingRouterOptions {
  authRepo: AuthRepository;
  networkRepo: NetworkRepository;
  realtimeHub?: RealtimeNotificationHub;
}

const createConnectionSchema = z.object({
  recipientId: z.string().trim().min(1, 'recipientId is required').max(120),
});

export function createV1NetworkingRouter(options: V1NetworkingRouterOptions): Router {
  const router = Router();
  const { authRepo, networkRepo, realtimeHub } = options;

  const requireAuth = createRequireAuth(authRepo);

  const ensureRepoReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!networkRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  // GET /api/v1/connections (accepted, incoming pending, sent pending + mutual counts)
  router.get(
    '/connections',
    requireAuth,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const overview = await networkRepo.listConnections(req.authUser!.id);
        res.json(overview);
      } catch (err) {
        console.error('List connections error:', err);
        res.status(500).json({ error: 'Failed to load connections.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // GET /api/v1/connections/mutual/:targetUserId
  router.get(
    '/connections/mutual/:targetUserId',
    requireAuth,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const mutualConnections = await networkRepo.getMutualConnections(
          req.authUser!.id,
          String(req.params['targetUserId'] || ''),
        );
        res.json({ mutualConnections });
      } catch (err) {
        console.error('Mutual connections error:', err);
        res
          .status(500)
          .json({ error: 'Failed to load mutual connections.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/connections (send connection request)
  router.post(
    '/connections',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = createConnectionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid connection request.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const result = await networkRepo.sendConnectionRequest(
          req.authUser!.id,
          parsed.data.recipientId,
        );
        const { notification, ...connection } = result;
        if (notification) {
          realtimeHub?.emitNotificationCreated(notification);
        }
        res.status(201).json({ connection, status: 'PENDING_SENT' });
      } catch (err) {
        if (err instanceof BadRequestError) {
          res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
          return;
        }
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
        console.error('Create connection error:', err);
        res
          .status(500)
          .json({ error: 'Failed to send connection request.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/connections/:id/accept (recipient only)
  router.patch(
    '/connections/:id/accept',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await networkRepo.acceptConnectionRequest(
          String(req.params['id'] || ''),
          req.authUser!.id,
        );
        const { notification, ...connection } = result;
        if (notification) {
          realtimeHub?.emitNotificationCreated(notification);
        }
        res.json({ connection });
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
        console.error('Accept connection error:', err);
        res.status(500).json({ error: 'Failed to accept connection.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/connections/:id/reject (recipient only)
  router.patch(
    '/connections/:id/reject',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await networkRepo.rejectConnectionRequest(
          String(req.params['id'] || ''),
          req.authUser!.id,
        );
        res.json(result);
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
        console.error('Reject connection error:', err);
        res.status(500).json({ error: 'Failed to reject connection.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // DELETE /api/v1/connections/:id (participants only)
  router.delete(
    '/connections/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        await networkRepo.removeConnection(String(req.params['id'] || ''), req.authUser!.id);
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
        console.error('Delete connection error:', err);
        res.status(500).json({ error: 'Failed to remove connection.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // POST /api/v1/endorsements (accepted connection required, no self/duplicate/nonexistent skill)
  router.post(
    '/endorsements',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const parsed = v1EndorsementInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid endorsement details.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const result = await networkRepo.createEndorsement(req.authUser!.id, parsed.data);
        const { notification, ...endorsementResult } = result;
        if (notification) {
          realtimeHub?.emitNotificationCreated(notification);
        }
        res.status(201).json(endorsementResult);
      } catch (err) {
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ConflictError) {
          res.status(409).json({ error: err.message, code: 'CONFLICT' });
          return;
        }
        console.error('Create endorsement error:', err);
        res.status(500).json({ error: 'Failed to submit endorsement.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // DELETE /api/v1/endorsements/:id (endorser only)
  router.delete(
    '/endorsements/:id',
    requireAuth,
    requireCsrf,
    ensureRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await networkRepo.removeEndorsement(
          String(req.params['id'] || ''),
          req.authUser!.id,
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        if (err instanceof ForbiddenError) {
          res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
          return;
        }
        console.error('Remove endorsement error:', err);
        res.status(500).json({ error: 'Failed to remove endorsement.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  return router;
}
