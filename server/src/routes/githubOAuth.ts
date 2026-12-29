import crypto from 'node:crypto';
import { Router } from 'express';
import type { GitHubOAuthUser } from '../../../shared/src/types.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getCookieBaseOptions,
  getRedirectUri,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from '../lib/oauthHelpers.ts';
import { timingSafeTokenEqual } from '../lib/jwt.ts';
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '../middleware/csrf.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_API = 'https://api.github.com/user';

function getSessionCookieOptions() {
  return {
    ...getCookieBaseOptions(),
    httpOnly: true,
  };
}

function getStateCookieOptions() {
  return {
    ...getCookieBaseOptions(),
    httpOnly: true,
    path: '/auth/callback',
  };
}

const githubCallbackRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
});

export const githubApiRouter = Router();
export const githubCallbackRouter = Router();

githubApiRouter.get('/url', (_req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
  if (!clientId) {
    res.status(501).json({
      error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.',
      code: 'INTEGRATION_NOT_CONFIGURED',
      missingEnvVars: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...getStateCookieOptions(),
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: 'read:user user:email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
});

githubCallbackRouter.get(['/auth/callback', '/auth/callback/'], githubCallbackRateLimiter, async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, getStateCookieOptions());

  const stateResult = consumeOAuthState(state, stateNonce);
  if (error || !code || !stateResult.valid) {
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
    return;
  }

  const clientId = process.env['GITHUB_CLIENT_ID']?.trim() || '';
  const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim() || '';
  if (!clientId || !clientSecret) {
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'GitHub OAuth credentials missing'));
    return;
  }

  try {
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
        code_verifier: stateResult.codeVerifier,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as { access_token?: string; error?: string };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...getSessionCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('GitHub OAuth callback error:', err);
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'GitHub token exchange failed'));
  }
});

githubApiRouter.get('/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  res.json({ connected: Boolean(getSessionToken(sid)) });
});

githubApiRouter.get('/profile', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'GitHub account is not linked', code: 'UNAUTHORIZED' });
    return;
  }

  try {
    const userResp = await fetch(GITHUB_USER_API, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'DevConnect-Pro',
      },
    });
    if (!userResp.ok) {
      res.status(502).json({ error: 'Failed to fetch GitHub profile', code: 'GITHUB_API_ERROR' });
      return;
    }
    const profile = (await userResp.json()) as GitHubOAuthUser;
    res.json({
      login: profile.login,
      name: profile.name,
      avatar_url: profile.avatar_url,
      html_url: profile.html_url,
      bio: profile.bio,
      public_repos: profile.public_repos,
      followers: profile.followers,
    });
  } catch (err) {
    console.error('GitHub profile fetch failed:', err);
    res.status(500).json({ error: 'Failed to reach GitHub API', code: 'INTERNAL_ERROR' });
  }
});

githubApiRouter.post('/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin', code: 'FORBIDDEN' });
    return;
  }
  const cookieCsrf = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  if (cookieCsrf) {
    const headerCsrf = req.headers[CSRF_HEADER_NAME] as string | undefined;
    if (!timingSafeTokenEqual(cookieCsrf, headerCsrf)) {
      res.status(403).json({ error: 'Invalid or missing CSRF token.', code: 'CSRF_TOKEN_INVALID' });
      return;
    }
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
  res.json({ ok: true });
});
