import { Router } from 'express';
import { getPlatformCapabilities } from '../config/env.ts';
import { getPrismaClient, isDatabaseConfigured } from '../db/prisma.ts';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let database: 'connected' | 'unconfigured' | 'error' = 'unconfigured';
  if (isDatabaseConfigured()) {
    try {
      await getPrismaClient().$queryRaw`SELECT 1`;
      database = 'connected';
    } catch {
      database = 'error';
    }
  }

  res.json({
    ok: true,
    status: database === 'error' ? 'degraded' : 'healthy',
    service: 'devconnect-pro-api',
    environment: process.env['NODE_ENV'] || 'development',
    database,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

healthRouter.get('/capabilities', (_req, res) => {
  res.json(getPlatformCapabilities());
});
