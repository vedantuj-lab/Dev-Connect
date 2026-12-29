import type { NextFunction, Request, Response } from 'express';
import { timingSafeTokenEqual } from '../lib/jwt.ts';
import { getAllowedFrontendOrigins } from '../lib/oauthHelpers.ts';

export const CSRF_COOKIE_NAME = 'devconnect_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const originHeader = req.headers.origin;
  if (originHeader) {
    const allowedOrigins = getAllowedFrontendOrigins();
    const hostHeader = req.headers.host;
    let parsedOrigin: URL | null = null;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      parsedOrigin = null;
    }

    const isHttpScheme =
      parsedOrigin?.protocol === 'http:' || parsedOrigin?.protocol === 'https:';
    const isAllowedOrigin = Boolean(parsedOrigin && allowedOrigins.includes(parsedOrigin.origin));
    const isSameHost = Boolean(parsedOrigin && isHttpScheme && hostHeader && parsedOrigin.host === hostHeader);

    if (!parsedOrigin || !isHttpScheme || (!isAllowedOrigin && !isSameHost)) {
      res.status(403).json({
        error: 'Forbidden request origin.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }
  }

  const cookieCsrf = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const headerCsrf = req.headers[CSRF_HEADER_NAME] as string | undefined;

  if (!timingSafeTokenEqual(cookieCsrf, headerCsrf)) {
    res.status(403).json({
      error: 'Invalid or missing CSRF token.',
      code: 'CSRF_TOKEN_INVALID',
    });
    return;
  }

  next();
}
