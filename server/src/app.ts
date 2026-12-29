import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getPrismaClient, isDatabaseConfigured } from './db/prisma.ts';
import type { CloudinaryUploader } from './lib/cloudinary.ts';
import { isAllowedRequestOrigin } from './lib/oauthHelpers.ts';
import { PrismaAuthRepository, type AuthRepository } from './repositories/authRepository.ts';
import {
  PrismaBlogRepository,
  type BlogRepository,
} from './repositories/blogRepository.ts';
import {
  PrismaDashboardRepository,
  type DashboardRepository,
} from './repositories/dashboardRepository.ts';
import {
  PrismaDiscoveryRepository,
  type DiscoveryRepository,
} from './repositories/discoveryRepository.ts';
import {
  PrismaNetworkRepository,
  type NetworkRepository,
} from './repositories/networkRepository.ts';
import {
  PrismaNotificationRepository,
  type NotificationRepository,
} from './repositories/notificationRepository.ts';
import {
  PrismaPortfolioRepository,
  type PortfolioRepository,
} from './repositories/portfolioRepository.ts';
import { githubApiRouter, githubCallbackRouter } from './routes/githubOAuth.ts';
import { healthRouter } from './routes/health.ts';
import { createStageRoutesRouter } from './routes/stageRoutes.ts';
import { createV1AuthRouter, type GitHubFetcher } from './routes/v1Auth.ts';
import { createV1BlogsRouter } from './routes/v1Blogs.ts';
import { createV1DevelopersRouter } from './routes/v1Developers.ts';
import { createV1NetworkingRouter } from './routes/v1Networking.ts';
import { createV1NotificationsRouter } from './routes/v1Notifications.ts';
import { createV1ProfilesRouter } from './routes/v1Profiles.ts';
import { createV1ProjectsRouter, type GitHubRepoFetcher } from './routes/v1Projects.ts';
import type { RealtimeNotificationHub } from './socket/realtimeHub.ts';

export interface ApiAppOptions {
  authRepo?: AuthRepository;
  portfolioRepo?: PortfolioRepository;
  blogRepo?: BlogRepository;
  discoveryRepo?: DiscoveryRepository;
  networkRepo?: NetworkRepository;
  notificationRepo?: NotificationRepository;
  dashboardRepo?: DashboardRepository;
  realtimeHub?: RealtimeNotificationHub;
  githubFetcher?: GitHubFetcher;
  githubRepoFetcher?: GitHubRepoFetcher;
  cloudinaryUploader?: CloudinaryUploader;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

export function createApiApp(options: ApiAppOptions = {}): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', (req, res, next) => {
    const originHeader = req.headers.origin;
    if (originHeader) {
      if (!isAllowedRequestOrigin(originHeader, req.headers.host)) {
        res.status(403).json({ error: 'Cross-origin request denied.', code: 'CORS_FORBIDDEN' });
        return;
      }
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', (_req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
        const record = body as Record<string, unknown>;
        const isError = res.statusCode >= 400;
        const message =
          typeof record['message'] === 'string'
            ? record['message']
            : typeof record['error'] === 'string'
              ? record['error']
              : isError
                ? 'Request failed.'
                : 'OK';
        return originalJson({
          success: typeof record['success'] === 'boolean' ? record['success'] : !isError,
          message,
          data: record['data'] !== undefined ? record['data'] : isError ? null : { ...record },
          ...record,
        });
      }
      return originalJson(body);
    };
    next();
  });

  const getClient = () => (isDatabaseConfigured() ? getPrismaClient() : null);
  const authRepo = options.authRepo ?? new PrismaAuthRepository(getClient);
  const portfolioRepo = options.portfolioRepo ?? new PrismaPortfolioRepository(getClient);
  const blogRepo = options.blogRepo ?? new PrismaBlogRepository(getClient);
  const discoveryRepo = options.discoveryRepo ?? new PrismaDiscoveryRepository(getClient);
  const networkRepo = options.networkRepo ?? new PrismaNetworkRepository(getClient);
  const notificationRepo =
    options.notificationRepo ?? new PrismaNotificationRepository(getClient);
  const dashboardRepo = options.dashboardRepo ?? new PrismaDashboardRepository(getClient);

  app.use('/api', healthRouter);
  app.use(
    '/api/v1',
    createV1AuthRouter({
      authRepo,
      githubFetcher: options.githubFetcher,
      rateLimitMax: options.rateLimitMax,
      rateLimitWindowMs: options.rateLimitWindowMs,
    }),
  );
  app.use(
    '/api/v1',
    createV1ProfilesRouter({
      authRepo,
      portfolioRepo,
      cloudinaryUploader: options.cloudinaryUploader,
    }),
  );
  app.use(
    '/api/v1',
    createV1ProjectsRouter({
      authRepo,
      portfolioRepo,
      cloudinaryUploader: options.cloudinaryUploader,
      githubRepoFetcher: options.githubRepoFetcher,
    }),
  );
  app.use(
    '/api/v1',
    createV1BlogsRouter({
      authRepo,
      blogRepo,
    }),
  );
  app.use(
    '/api/v1',
    createV1DevelopersRouter({
      authRepo,
      discoveryRepo,
      realtimeHub: options.realtimeHub,
    }),
  );
  app.use(
    '/api/v1',
    createV1NetworkingRouter({
      authRepo,
      networkRepo,
      realtimeHub: options.realtimeHub,
    }),
  );
  app.use(
    '/api/v1',
    createV1NotificationsRouter({
      authRepo,
      notificationRepo,
      dashboardRepo,
      realtimeHub: options.realtimeHub,
    }),
  );

  // Legacy/helper endpoints
  app.use('/api/auth/github', githubApiRouter);
  app.use('/api', createStageRoutesRouter(authRepo));
  app.use(githubCallbackRouter);

  // Global JSON error handler (malformed JSON bodies & unexpected route errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'Malformed JSON request payload.',
        code: 'INVALID_JSON',
      });
      return;
    }
    console.error('Unhandled API error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'An unexpected server error occurred.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  return app;
}
