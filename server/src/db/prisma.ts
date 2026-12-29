import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as typeof globalThis & {
  __devConnectPrisma?: PrismaClient;
};

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env['DATABASE_URL']?.trim());
}

export function getPrismaClient(): PrismaClient {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!globalForPrisma.__devConnectPrisma) {
    globalForPrisma.__devConnectPrisma = new PrismaClient({
      log: process.env['NODE_ENV'] === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalForPrisma.__devConnectPrisma;
}
