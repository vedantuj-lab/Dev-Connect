import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../lib/jwt.ts';
import type { AuthRepository, StoredUserRecord } from '../repositories/authRepository.ts';

export const AUTH_COOKIE_NAME = 'devconnect_session';

export interface AuthenticatedRequest extends Request {
  authUser?: StoredUserRecord;
}

function extractSessionToken(req: Request): string | null {
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  return null;
}

export function createRequireAuth(authRepo: AuthRepository) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!authRepo.isReady()) {
      res.status(503).json({
        error: 'PostgreSQL authentication database is not configured (missing DATABASE_URL).',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }

    const token = extractSessionToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Authentication required.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    try {
      const decoded = verifyAccessToken(token);
      const user = await authRepo.findUserById(decoded.sub);
      if (!user || user.tokenVersion !== decoded.tokenVersion) {
        res.status(401).json({
          error: 'Session has expired or been revoked.',
          code: 'SESSION_REVOKED',
        });
        return;
      }
      req.authUser = user;
      next();
    } catch {
      res.status(401).json({
        error: 'Invalid or expired authentication token.',
        code: 'INVALID_TOKEN',
      });
    }
  };
}

export function createOptionalAuth(authRepo: AuthRepository) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    if (!authRepo.isReady()) {
      next();
      return;
    }
    const token = extractSessionToken(req);
    if (!token) {
      next();
      return;
    }
    try {
      const decoded = verifyAccessToken(token);
      const user = await authRepo.findUserById(decoded.sub);
      if (user && user.tokenVersion === decoded.tokenVersion) {
        req.authUser = user;
      }
    } catch {
      // Optional auth ignores invalid tokens
    }
    next();
  };
}
