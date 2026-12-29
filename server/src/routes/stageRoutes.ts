import crypto from 'node:crypto';
import { Router } from 'express';
import { getPrismaClient, isDatabaseConfigured } from '../db/prisma.ts';
import { createRequireAuth } from '../middleware/auth.ts';
import { requireCsrf } from '../middleware/csrf.ts';
import { PrismaAuthRepository, type AuthRepository } from '../repositories/authRepository.ts';

/**
 * Real Cloudinary upload signature generator when credentials exist;
 * returns explicit HTTP 501 when unconfigured (never fakes signed URLs).
 */
export function createStageRoutesRouter(authRepo: AuthRepository): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authRepo);

  router.post('/uploads/cloudinary-signature', requireAuth, requireCsrf, (req, res) => {
    const cloudName = process.env['CLOUDINARY_CLOUD_NAME']?.trim();
    const apiKey = process.env['CLOUDINARY_API_KEY']?.trim();
    const apiSecret = process.env['CLOUDINARY_API_SECRET']?.trim();

    if (!cloudName || !apiKey || !apiSecret) {
      const missing: string[] = [];
      if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
      if (!apiKey) missing.push('CLOUDINARY_API_KEY');
      if (!apiSecret) missing.push('CLOUDINARY_API_SECRET');
      res.status(501).json({
        error: 'Cloudinary media upload credentials are not configured.',
        code: 'INTEGRATION_NOT_CONFIGURED',
        missingEnvVars: missing,
      });
      return;
    }

    const rawFolder = typeof req.body?.folder === 'string' ? req.body.folder : '';
    const cleaned = rawFolder.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const folder =
      !cleaned || cleaned === 'devconnect' ? 'devconnect/uploads' : `devconnect/${cleaned}`;

    const timestamp = Math.floor(Date.now() / 1000);
    const signatureBase = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

    res.json({
      cloudName,
      apiKey,
      timestamp,
      folder,
      signature,
    });
  });

  return router;
}

export const stageRoutesRouter = createStageRoutesRouter(
  new PrismaAuthRepository(() => (isDatabaseConfigured() ? getPrismaClient() : null)),
);
