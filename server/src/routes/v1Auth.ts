import { Router, type Response } from 'express';
import { loginInputSchema, registerInputSchema } from '../../../shared/src/validation.ts';
import {
  SESSION_DURATION_SECONDS,
  generateCsrfToken,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from '../lib/jwt.ts';
import {
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  getCookieBaseOptions,
  getRedirectUri,
  renderOAuthCallbackHtml,
} from '../lib/oauthHelpers.ts';
import {
  AUTH_COOKIE_NAME,
  createOptionalAuth,
  createRequireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { CSRF_COOKIE_NAME, requireCsrf } from '../middleware/csrf.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';
import {
  ConflictError,
  NotFoundError,
  toAuthenticatedUser,
  type AuthRepository,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_API = 'https://api.github.com/user';
const GITHUB_EMAILS_API = 'https://api.github.com/user/emails';

export interface GitHubFetcher {
  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  }): Promise<{
    accessToken: string;
    refreshToken: string | null;
    expiresIn: number | null;
    scope: string | null;
  }>;
  fetchIdentity(accessToken: string): Promise<{
    githubId: string;
    login: string;
    name: string | null;
    avatarUrl: string | null;
    bio: string | null;
    email: string | null;
    emailVerified: boolean;
  }>;
}

const defaultGitHubFetcher: GitHubFetcher = {
  async exchangeCode({ code, codeVerifier, redirectUri, clientId, clientSecret }) {
    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }),
    });

    const data = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || 'GitHub token exchange failed');
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresIn: typeof data.expires_in === 'number' ? data.expires_in : null,
      scope: data.scope ?? null,
    };
  },

  async fetchIdentity(accessToken) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'DevConnect-Pro',
    };

    const userResp = await fetch(GITHUB_USER_API, { headers });
    if (!userResp.ok) {
      throw new Error('Failed to verify GitHub user identity');
    }
    const userJson = (await userResp.json()) as {
      id: number;
      login: string;
      name: string | null;
      avatar_url: string | null;
      bio: string | null;
      email: string | null;
    };

    let primaryEmail = userJson.email;
    let emailVerified = false;

    const emailResp = await fetch(GITHUB_EMAILS_API, { headers });
    if (emailResp.ok) {
      const emails = (await emailResp.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const primary = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified);
      if (primary) {
        primaryEmail = primary.email;
        emailVerified = primary.verified;
      }
    }

    return {
      githubId: String(userJson.id),
      login: userJson.login,
      name: userJson.name,
      avatarUrl: userJson.avatar_url,
      bio: userJson.bio,
      email: primaryEmail,
      emailVerified,
    };
  },
};

// Cookie base options shared via oauthHelpers.ts

function setSessionCookies(res: Response, user: StoredUserRecord): { csrfToken: string; expiresAt: string } {
  const { token, expiresAt } = signAccessToken({
    sub: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
  });
  const csrfToken = generateCsrfToken();
  const base = getCookieBaseOptions();

  res.cookie(AUTH_COOKIE_NAME, token, {
    ...base,
    httpOnly: true,
    maxAge: SESSION_DURATION_SECONDS * 1000,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...base,
    httpOnly: false,
    maxAge: SESSION_DURATION_SECONDS * 1000,
  });

  return { csrfToken, expiresAt: expiresAt.toISOString() };
}

function clearSessionCookies(res: Response): void {
  const base = getCookieBaseOptions();
  res.clearCookie(AUTH_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false });
}

export interface V1AuthRouterOptions {
  authRepo: AuthRepository;
  githubFetcher?: GitHubFetcher;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

export function createV1AuthRouter(options: V1AuthRouterOptions): Router {
  const router = Router();
  const { authRepo } = options;
  const githubFetcher = options.githubFetcher ?? defaultGitHubFetcher;

  const requireAuth = createRequireAuth(authRepo);
  const optionalAuth = createOptionalAuth(authRepo);

  const authRateLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? 15 * 60 * 1000,
    maxRequests: options.rateLimitMax ?? 10,
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
      return `${req.ip || 'unknown'}:${req.path}:${email}`;
    },
  });

  // POST /api/v1/auth/register
  router.post('/auth/register', authRateLimiter, async (req, res) => {
    const parsed = registerInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid registration details.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    if (!authRepo.isReady()) {
      res.status(503).json({
        error:
          'PostgreSQL authentication database is not configured. Add DATABASE_URL to .env or Settings > Secrets and run Prisma migrations.',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }

    try {
      const passwordHash = await hashPassword(parsed.data.password);
      const user = await authRepo.createEmailUser({
        email: parsed.data.email,
        passwordHash,
        displayName: parsed.data.displayName,
        username: parsed.data.username,
      });

      const session = setSessionCookies(res, user);
      res.status(201).json({
        user: toAuthenticatedUser(user),
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      });
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          code: 'DUPLICATE_ACCOUNT',
        });
        return;
      }
      console.error('Registration error:', err);
      res.status(500).json({
        error: 'Registration failed due to a server error.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  // POST /api/v1/auth/login
  router.post('/auth/login', authRateLimiter, async (req, res) => {
    const parsed = loginInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid email or password format.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    if (!authRepo.isReady()) {
      res.status(503).json({
        error:
          'PostgreSQL authentication database is not configured. Add DATABASE_URL to enable email/password login.',
        code: 'DATABASE_NOT_CONFIGURED',
        missingEnvVars: ['DATABASE_URL'],
      });
      return;
    }

    try {
      const user = await authRepo.findUserByEmail(parsed.data.email);
      if (!user || !user.passwordHash) {
        res.status(401).json({
          error: 'Invalid email or password.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      const passwordValid = await verifyPassword(parsed.data.password, user.passwordHash);
      if (!passwordValid) {
        res.status(401).json({
          error: 'Invalid email or password.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      await authRepo.updateLastLogin(user.id);
      const session = setSessionCookies(res, user);
      res.json({
        user: toAuthenticatedUser(user),
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({
        error: 'Login failed due to a server error.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  // POST /api/v1/auth/logout
  router.post('/auth/logout', requireCsrf, optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.authUser && authRepo.isReady()) {
        await authRepo.incrementTokenVersion(req.authUser.id);
      }
      clearSessionCookies(res);
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      clearSessionCookies(res);
      res.status(500).json({ error: 'Failed to revoke session.', code: 'INTERNAL_ERROR' });
    }
  });

  // GET /api/v1/auth/me
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const existingCsrf =
      (req.cookies?.[CSRF_COOKIE_NAME] as string | undefined) || generateCsrfToken();
    if (!req.cookies?.[CSRF_COOKIE_NAME]) {
      const base = getCookieBaseOptions();
      res.cookie(CSRF_COOKIE_NAME, existingCsrf, {
        ...base,
        httpOnly: false,
        maxAge: SESSION_DURATION_SECONDS * 1000,
      });
    }
    res.json({
      user: toAuthenticatedUser(req.authUser!),
      csrfToken: existingCsrf,
    });
  });

  // GET /api/v1/auth/github (PKCE + CSRF state + nonce)
  router.get('/auth/github', optionalAuth, (req: AuthenticatedRequest, res) => {
    const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
    const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(501).json({
        error:
          'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.',
        code: 'INTEGRATION_NOT_CONFIGURED',
        missingEnvVars: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
      });
      return;
    }

    const { state, nonce, codeChallenge } = createOAuthState(req.authUser?.id);
    const base = getCookieBaseOptions();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...base,
      httpOnly: true,
      path: '/api/v1/auth/github/callback',
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/api/v1/auth/github/callback'),
      response_type: 'code',
      scope: 'read:user user:email',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    const authorizeUrl = `${GITHUB_AUTHORIZE_URL}?${params.toString()}`;
    if (req.query['mode'] === 'json' || req.headers.accept?.includes('application/json')) {
      res.json({ url: authorizeUrl });
      return;
    }
    res.redirect(302, authorizeUrl);
  });

  // GET /api/v1/auth/github/callback
  router.get(['/auth/github/callback', '/auth/github/callback/'], authRateLimiter, async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    const base = getCookieBaseOptions();
    res.clearCookie(STATE_COOKIE_NAME, {
      ...base,
      httpOnly: true,
      path: '/api/v1/auth/github/callback',
    });

    const stateCheck = consumeOAuthState(state, stateNonce);
    if (error || !code || !stateCheck.valid) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
      return;
    }

    const clientId = process.env['GITHUB_CLIENT_ID']?.trim() || '';
    const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim() || '';
    if (!clientId || !clientSecret) {
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'GitHub OAuth credentials missing'));
      return;
    }

    if (!authRepo.isReady()) {
      res
        .status(503)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'PostgreSQL DATABASE_URL must be configured to persist GitHub OAuth accounts.',
          ),
        );
      return;
    }

    try {
      const tokenResult = await githubFetcher.exchangeCode({
        code,
        codeVerifier: stateCheck.codeVerifier,
        redirectUri: getRedirectUri('/api/v1/auth/github/callback'),
        clientId,
        clientSecret,
      });

      const identity = await githubFetcher.fetchIdentity(tokenResult.accessToken);
      const expiresAt =
        tokenResult.expiresIn !== null
          ? new Date(Date.now() + tokenResult.expiresIn * 1000)
          : null;

      const user = await authRepo.upsertGitHubAccount({
        linkUserId: stateCheck.linkUserId,
        githubId: identity.githubId,
        email: identity.email,
        emailVerified: identity.emailVerified,
        login: identity.login,
        name: identity.name,
        avatarUrl: identity.avatarUrl,
        bio: identity.bio,
        accessToken: tokenResult.accessToken,
        refreshToken: tokenResult.refreshToken,
        expiresAt,
        scope: tokenResult.scope,
      });

      setSessionCookies(res, user);
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub authentication failed';
      const statusCode = err instanceof ConflictError ? 409 : 500;
      res.status(statusCode).type('html').send(renderOAuthCallbackHtml(false, msg));
    }
  });

  // POST /api/v1/auth/github/unlink (disconnect linked GitHub OAuth account)
  router.post(
    '/auth/github/unlink',
    requireAuth,
    requireCsrf,
    async (req: AuthenticatedRequest, res) => {
      if (!authRepo.isReady()) {
        res.status(503).json({
          error: 'PostgreSQL authentication database is not configured.',
          code: 'DATABASE_NOT_CONFIGURED',
          missingEnvVars: ['DATABASE_URL'],
        });
        return;
      }
      if (!authRepo.unlinkGitHubAccount) {
        res.status(501).json({
          error: 'GitHub unlinking is not supported by this repository.',
          code: 'NOT_IMPLEMENTED',
        });
        return;
      }
      try {
        const updated = await authRepo.unlinkGitHubAccount(req.authUser!.id);
        res.json({ ok: true, githubLinked: false, user: toAuthenticatedUser(updated) });
      } catch (err) {
        if (err instanceof NotFoundError) {
          res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
          return;
        }
        console.error('GitHub unlink error:', err);
        res.status(500).json({ error: 'Failed to unlink GitHub account.', code: 'INTERNAL_ERROR' });
      }
    },
  );

  // Protected API endpoint: authenticated user's PostgreSQL activity log
  router.get('/activity', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const activities = await authRepo.listUserActivities(req.authUser!.id);
      res.json({ activities });
    } catch (err) {
      console.error('Failed to fetch activities:', err);
      res.status(500).json({ error: 'Failed to load activity log.', code: 'INTERNAL_ERROR' });
    }
  });

  return router;
}
