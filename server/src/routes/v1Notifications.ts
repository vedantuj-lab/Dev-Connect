import { Router, type NextFunction, type Request, type Response } from 'express';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { requireCsrf } from '../middleware/csrf.ts';
import {
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
} from '../repositories/authRepository.ts';
import type { DashboardRepository } from '../repositories/dashboardRepository.ts';
import type { NotificationRepository } from '../repositories/notificationRepository.ts';
import type { RealtimeNotificationHub } from '../socket/realtimeHub.ts';

export interface V1NotificationsRouterOptions {
  authRepo: AuthRepository;
  notificationRepo: NotificationRepository;
  dashboardRepo: DashboardRepository;
  realtimeHub?: RealtimeNotificationHub;
}

export function createV1NotificationsRouter(options: V1NotificationsRouterOptions): Router {
  const router = Router();
  const { authRepo, notificationRepo, dashboardRepo, realtimeHub } = options;

  const requireAuth = createRequireAuth(authRepo);

  const ensureNotificationRepoReady = (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!notificationRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  const ensureDashboardRepoReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!dashboardRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }
    next();
  };

  // GET /api/v1/notifications
  router.get(
    '/notifications',
    requireAuth,
    ensureNotificationRepoReady,
    async (req: AuthenticatedRequest, res) => {
      const rawLimit = Number(req.query['limit'] ?? 40);
      const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 40;

      try {
        const feed = await notificationRepo.listNotifications(req.authUser!.id, limit);
        res.json(feed);
      } catch (err) {
        console.error('List notifications error:', err);
        res.status(500).json({ error: 'Failed to load notifications.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/notifications/read-all (must come before /:id/read)
  router.patch(
    '/notifications/read-all',
    requireAuth,
    requireCsrf,
    ensureNotificationRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await notificationRepo.markAllAsRead(req.authUser!.id);
        realtimeHub?.emitNotificationsReadAll({
          recipientId: req.authUser!.id,
          unreadCount: result.unreadCount,
        });
        res.json(result);
      } catch (err) {
        console.error('Mark all notifications read error:', err);
        res
          .status(500)
          .json({ error: 'Failed to mark notifications as read.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // PATCH /api/v1/notifications/:id/read
  router.patch(
    '/notifications/:id/read',
    requireAuth,
    requireCsrf,
    ensureNotificationRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await notificationRepo.markAsRead(
          String(req.params['id'] || ''),
          req.authUser!.id,
        );
        realtimeHub?.emitNotificationRead({
          recipientId: req.authUser!.id,
          id: result.notification.id,
          unreadCount: result.unreadCount,
        });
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
        console.error('Mark notification read error:', err);
        res
          .status(500)
          .json({ error: 'Failed to mark notification as read.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // GET /api/v1/dashboard (personalized real-DB dashboard metrics & suggestions)
  router.get(
    '/dashboard',
    requireAuth,
    ensureDashboardRepoReady,
    async (req: AuthenticatedRequest, res) => {
      try {
        const dashboard = await dashboardRepo.getDashboard(req.authUser!.id);
        res.json(dashboard);
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        console.error('Dashboard load error:', err);
        res.status(500).json({ error: 'Failed to load dashboard data.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  return router;
}
