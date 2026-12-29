import crypto from 'node:crypto';
import type { PlatformCapabilities } from '../../../shared/src/types.ts';

const globalForJwt = globalThis as typeof globalThis & {
  __devConnectFallbackJwtSecret?: string;
};

export function getJwtSecret(): string {
  const configured = process.env['JWT_SECRET'];
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!globalForJwt.__devConnectFallbackJwtSecret) {
    globalForJwt.__devConnectFallbackJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForJwt.__devConnectFallbackJwtSecret;
}

export function getPlatformCapabilities(): PlatformCapabilities {
  const hasGithubId = Boolean(process.env['GITHUB_CLIENT_ID']?.trim());
  const hasGithubSecret = Boolean(process.env['GITHUB_CLIENT_SECRET']?.trim());
  const missingGithub: string[] = [];
  if (!hasGithubId) missingGithub.push('GITHUB_CLIENT_ID');
  if (!hasGithubSecret) missingGithub.push('GITHUB_CLIENT_SECRET');

  const hasCloudName = Boolean(process.env['CLOUDINARY_CLOUD_NAME']?.trim());
  const hasCloudKey = Boolean(process.env['CLOUDINARY_API_KEY']?.trim());
  const hasCloudSecret = Boolean(process.env['CLOUDINARY_API_SECRET']?.trim());
  const missingCloudinary: string[] = [];
  if (!hasCloudName) missingCloudinary.push('CLOUDINARY_CLOUD_NAME');
  if (!hasCloudKey) missingCloudinary.push('CLOUDINARY_API_KEY');
  if (!hasCloudSecret) missingCloudinary.push('CLOUDINARY_API_SECRET');

  const hasDbUrl = Boolean(process.env['DATABASE_URL']?.trim());

  return {
    service: 'DevConnect Pro API',
    stage: 'Stage 1 Foundation + Live Firestore & Socket.IO',
    firebasePersistence: true,
    realtimeSocketIo: true,
    githubOAuth: {
      configured: missingGithub.length === 0,
      mode: missingGithub.length === 0 ? 'active' : 'unconfigured',
      missingEnvVars: missingGithub,
      notes:
        missingGithub.length === 0
          ? 'GitHub OAuth 2.0 popup flow is ready.'
          : 'Configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets to enable GitHub account linking.',
    },
    cloudinary: {
      configured: missingCloudinary.length === 0,
      mode: missingCloudinary.length === 0 ? 'active' : 'unconfigured',
      missingEnvVars: missingCloudinary,
      notes:
        missingCloudinary.length === 0
          ? 'Cloudinary signed upload endpoint is active.'
          : 'Configure Cloudinary credentials for Stage 2 avatar and project cover uploads.',
    },
    postgresPrisma: {
      configured: hasDbUrl,
      mode: hasDbUrl ? 'active' : 'unconfigured',
      missingEnvVars: hasDbUrl ? [] : ['DATABASE_URL'],
      notes: hasDbUrl
        ? 'PostgreSQL DATABASE_URL is configured and Prisma ORM auth/data persistence is active.'
        : 'Set DATABASE_URL to connect PostgreSQL + Prisma (12 models & SQL migration ready in server/prisma/).',
    },
    jwtEmailAuth: {
      configured: hasDbUrl,
      mode: hasDbUrl ? 'active' : 'unconfigured',
      missingEnvVars: hasDbUrl ? [] : ['DATABASE_URL'],
      notes: hasDbUrl
        ? 'Argon2id + JWT HTTP-only cookie authentication (/api/v1/auth/*) is active.'
        : 'Set DATABASE_URL to enable PostgreSQL-backed Argon2id email registration and login (/api/v1/auth/*).',
    },
  };
}
