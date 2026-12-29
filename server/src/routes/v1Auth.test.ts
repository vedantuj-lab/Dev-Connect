import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { createApiApp } from '../app.ts';
import { signAccessToken } from '../lib/jwt.ts';
import {
  ConflictError,
  NotFoundError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';
import type { GitHubFetcher } from './v1Auth.ts';

class InMemoryAuthRepository implements AuthRepository {
  users = new Map<string, StoredUserRecord>();
  activities: Array<{
    id: string;
    userId: string;
    type: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  }> = [];
  private seq = 1;

  isReady(): boolean {
    return true;
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const target = email.toLowerCase().trim();
    for (const user of this.users.values()) {
      if (user.email === target) return user;
    }
    return null;
  }

  async findUserById(id: string): Promise<StoredUserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async createEmailUser(input: {
    email: string;
    passwordHash: string;
    displayName: string;
    username: string;
  }): Promise<StoredUserRecord> {
    const normalizedEmail = input.email.toLowerCase().trim();
    const normalizedUsername = input.username.toLowerCase().trim();

    for (const existing of this.users.values()) {
      if (existing.email === normalizedEmail) {
        throw new ConflictError('An account with that email address already exists.');
      }
      if (existing.profile?.username === normalizedUsername) {
        throw new ConflictError('An account with that username already exists.');
      }
    }

    const id = `user_${this.seq++}`;
    const record: StoredUserRecord = {
      id,
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      emailVerified: false,
      tokenVersion: 1,
      createdAt: new Date(),
      profile: {
        username: normalizedUsername,
        displayName: input.displayName.trim(),
        headline: null,
        bio: null,
        location: null,
        interests: [],
        githubHandle: null,
        githubUrl: null,
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: null,
        avatarPublicId: null,
        openToWork: true,
        visibility: 'PUBLIC',
      },
      oauthAccounts: [],
    };
    this.users.set(id, record);
    this.activities.unshift({
      id: `act_${this.seq++}`,
      userId: id,
      type: 'USER_REGISTERED',
      entityType: 'User',
      entityId: id,
      createdAt: new Date().toISOString(),
    });
    return record;
  }

  async updateLastLogin(): Promise<void> {
    // No-op in test store
  }

  async incrementTokenVersion(userId: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.tokenVersion += 1;
    }
  }

  async upsertGitHubAccount(input: GitHubLinkInput): Promise<StoredUserRecord> {
    for (const user of this.users.values()) {
      const gh = user.oauthAccounts.find(
        (acc) => acc.provider === 'github' && acc.providerAccountId === input.githubId,
      );
      if (gh) {
        if (input.linkUserId && user.id !== input.linkUserId) {
          throw new ConflictError('This GitHub account is already linked to another user.');
        }
        return user;
      }
    }

    if (input.linkUserId) {
      const existing = this.users.get(input.linkUserId);
      if (!existing) throw new Error('User not found');
      existing.oauthAccounts.push({
        provider: 'github',
        providerAccountId: input.githubId,
        expiresAt: input.expiresAt,
      });
      if (existing.profile && !existing.profile.githubHandle) {
        existing.profile.githubHandle = input.login;
      }
      this.activities.unshift({
        id: `act_${this.seq++}`,
        userId: existing.id,
        type: 'GITHUB_LINKED',
        entityType: 'OAuthAccount',
        entityId: input.githubId,
        createdAt: new Date().toISOString(),
      });
      return existing;
    }

    const normalizedEmail = (input.email || `${input.login}@users.noreply.github.com`)
      .toLowerCase()
      .trim();
    const byEmail = await this.findUserByEmail(normalizedEmail);
    if (byEmail) {
      if (!input.emailVerified || !byEmail.emailVerified) {
        throw new ConflictError(
          'An account with this email already exists. Sign in with your email password first, then link GitHub in Account Settings.',
        );
      }
      byEmail.oauthAccounts.push({
        provider: 'github',
        providerAccountId: input.githubId,
        expiresAt: input.expiresAt,
      });
      return byEmail;
    }

    const id = `user_${this.seq++}`;
    const record: StoredUserRecord = {
      id,
      email: normalizedEmail,
      passwordHash: null,
      emailVerified: input.emailVerified,
      tokenVersion: 1,
      createdAt: new Date(),
      profile: {
        username: input.login.toLowerCase(),
        displayName: input.name || input.login,
        headline: null,
        bio: input.bio,
        location: null,
        interests: [],
        githubHandle: input.login,
        githubUrl: `https://github.com/${input.login}`,
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: input.avatarUrl,
        avatarPublicId: null,
        openToWork: true,
        visibility: 'PUBLIC',
      },
      oauthAccounts: [
        {
          provider: 'github',
          providerAccountId: input.githubId,
          expiresAt: input.expiresAt,
        },
      ],
    };
    this.users.set(id, record);
    this.activities.unshift({
      id: `act_${this.seq++}`,
      userId: id,
      type: 'USER_REGISTERED',
      entityType: 'User',
      entityId: id,
      createdAt: new Date().toISOString(),
    });
    return record;
  }

  async listUserActivities(userId: string) {
    return this.activities.filter((a) => a.userId === userId);
  }

  async unlinkGitHubAccount(userId: string): Promise<StoredUserRecord> {
    const user = this.users.get(userId);
    if (!user) throw new NotFoundError('User not found.');
    const hadGithub = user.oauthAccounts.some((acc) => acc.provider === 'github');
    if (!hadGithub) {
      throw new NotFoundError('No linked GitHub account found.');
    }
    user.oauthAccounts = user.oauthAccounts.filter((acc) => acc.provider !== 'github');
    this.activities.unshift({
      id: `act_${this.seq++}`,
      userId,
      type: 'PROFILE_UPDATED',
      entityType: 'OAuthAccount',
      entityId: 'github',
      createdAt: new Date().toISOString(),
    });
    return user;
  }
}

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const parsed: Record<string, string> = {};
  for (const item of list) {
    const [pair] = item.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    const val = decodeURIComponent(pair.slice(eqIndex + 1).trim());
    parsed[name] = val;
  }
  return parsed;
}

describe('/api/v1/auth integration suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'test-secret-key-for-vitest-integration-32chars';
    process.env['APP_URL'] = 'http://localhost:3000';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('fails transparently with 503 DATABASE_NOT_CONFIGURED when PostgreSQL is unconfigured', async () => {
    delete process.env['DATABASE_URL'];
    const app = createApiApp();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'dev@example.com',
      password: 'StrongPassword123!',
      displayName: 'Ada Lovelace',
      username: 'adalovelace',
    });
    expect(reg.status).toBe(503);
    expect(reg.body.code).toBe('DATABASE_NOT_CONFIGURED');

    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@example.com',
      password: 'StrongPassword123!',
    });
    expect(login.status).toBe(503);
    expect(login.body.code).toBe('DATABASE_NOT_CONFIGURED');

    const me = await request(app).get('/api/v1/auth/me');
    expect(me.status).toBe(503);
    expect(me.body.code).toBe('DATABASE_NOT_CONFIGURED');
  });

  it('registers with Argon2id, blocks duplicates, logs in, protects routes, enforces CSRF, and revokes tokens on logout', async () => {
    const repo = new InMemoryAuthRepository();
    const app = createApiApp({ authRepo: repo, rateLimitMax: 20 });

    // 1. Register a developer account
    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'Ada@Example.com',
      password: 'StrongPassword123!',
      displayName: 'Ada Lovelace',
      username: 'adalovelace',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe('ada@example.com');
    expect(regRes.body.user.username).toBe('adalovelace');
    expect(regRes.body.user.passwordHash).toBeUndefined();
    expect(typeof regRes.body.csrfToken).toBe('string');

    const storedUser = await repo.findUserByEmail('ada@example.com');
    expect(storedUser?.passwordHash?.startsWith('$argon2id$')).toBe(true);

    const setCookie = regRes.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    const cookies = extractCookies(setCookie);
    expect(cookies['devconnect_session']).toBeTruthy();
    expect(cookies['devconnect_csrf']).toBe(regRes.body.csrfToken);

    const rawSetCookieList = Array.isArray(setCookie) ? setCookie : [setCookie!];
    const sessionCookieLine = rawSetCookieList.find((c) => c.startsWith('devconnect_session='));
    expect(sessionCookieLine?.toLowerCase()).toContain('httponly');

    // 2. Duplicate email -> 409
    const dupEmail = await request(app).post('/api/v1/auth/register').send({
      email: 'ADA@example.com',
      password: 'AnotherPassword123!',
      displayName: 'Ada Two',
      username: 'adatwo',
    });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.code).toBe('DUPLICATE_ACCOUNT');

    // 3. Duplicate username -> 409
    const dupUsername = await request(app).post('/api/v1/auth/register').send({
      email: 'ada2@example.com',
      password: 'AnotherPassword123!',
      displayName: 'Ada Two',
      username: 'AdaLovelace',
    });
    expect(dupUsername.status).toBe(409);
    expect(dupUsername.body.code).toBe('DUPLICATE_ACCOUNT');

    // 4. Invalid credentials -> 401
    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'ada@example.com',
      password: 'WrongPassword999!',
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.code).toBe('INVALID_CREDENTIALS');

    const unknownUser = await request(app).post('/api/v1/auth/login').send({
      email: 'ghost@example.com',
      password: 'StrongPassword123!',
    });
    expect(unknownUser.status).toBe(401);

    // 5. Protected routes reject unauthenticated & tampered JWTs
    const unauthMe = await request(app).get('/api/v1/auth/me');
    expect(unauthMe.status).toBe(401);
    expect(unauthMe.body.code).toBe('UNAUTHORIZED');

    const tamperedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', ['devconnect_session=not.a.valid.jwt']);
    expect(tamperedMe.status).toBe(401);
    expect(tamperedMe.body.code).toBe('INVALID_TOKEN');

    // 6. Valid login sets fresh HTTP-only cookie and grants access to protected endpoints
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'ada@example.com',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const loginCookies = extractCookies(loginRes.headers['set-cookie']);
    const cookieHeader = `devconnect_session=${loginCookies['devconnect_session']}; devconnect_csrf=${loginCookies['devconnect_csrf']}`;

    const authMe = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader);
    expect(authMe.status).toBe(200);
    expect(authMe.body.user.email).toBe('ada@example.com');

    const activityRes = await request(app).get('/api/v1/activity').set('Cookie', cookieHeader);
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.activities).toHaveLength(1);
    expect(activityRes.body.activities[0].type).toBe('USER_REGISTERED');

    // 7. CSRF enforcement on POST /api/v1/auth/logout
    const logoutNoCsrf = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader);
    expect(logoutNoCsrf.status).toBe(403);
    expect(logoutNoCsrf.body.code).toBe('CSRF_TOKEN_INVALID');

    const logoutBadOrigin = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', loginCookies['devconnect_csrf']!);
    expect(logoutBadOrigin.status).toBe(403);
    expect(['CORS_FORBIDDEN', 'CSRF_ORIGIN_MISMATCH']).toContain(logoutBadOrigin.body.code);

    const logoutOk = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', loginCookies['devconnect_csrf']!);
    expect(logoutOk.status).toBe(200);
    expect(logoutOk.body.ok).toBe(true);

    // 8. Previous JWT cookie is now revoked server-side via tokenVersion increment
    const reusedTokenRes = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader);
    expect(reusedTokenRes.status).toBe(401);
    expect(reusedTokenRes.body.code).toBe('SESSION_REVOKED');
  });

  it('rejects expired JWT tokens on protected routes', async () => {
    const repo = new InMemoryAuthRepository();
    const app = createApiApp({ authRepo: repo });

    const { token } = signAccessToken({
      sub: 'user_1',
      email: 'expired@example.com',
      tokenVersion: 1,
    });
    // Override with an explicitly expired token signed with the same secret
    const expiredJwt = await import('jsonwebtoken').then((m) =>
      m.default.sign(
        { sub: 'user_1', email: 'expired@example.com', tokenVersion: 1 },
        process.env['JWT_SECRET']!,
        { expiresIn: -10, issuer: 'devconnect-pro', audience: 'devconnect-pro-web' },
      ),
    );
    expect(token).not.toBe(expiredJwt);

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredJwt}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });

  it('enforces sliding-window login rate limiting with Retry-After headers', async () => {
    const repo = new InMemoryAuthRepository();
    const app = createApiApp({
      authRepo: repo,
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
    });

    const first = await request(app).post('/api/v1/auth/login').send({
      email: 'limit@example.com',
      password: 'Password123!',
    });
    expect(first.status).toBe(401);

    const second = await request(app).post('/api/v1/auth/login').send({
      email: 'limit@example.com',
      password: 'Password123!',
    });
    expect(second.status).toBe(401);

    const third = await request(app).post('/api/v1/auth/login').send({
      email: 'limit@example.com',
      password: 'Password123!',
    });
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.headers['x-ratelimit-remaining']).toBe('0');
  });

  it('implements GitHub OAuth with PKCE S256, state/nonce validation, safe linking, and takeover protection', async () => {
    process.env['GITHUB_CLIENT_ID'] = 'gh-client-id-test';
    process.env['GITHUB_CLIENT_SECRET'] = 'gh-client-secret-test';

    const repo = new InMemoryAuthRepository();
    let capturedVerifier = '';
    const mockGitHubFetcher: GitHubFetcher = {
      async exchangeCode({ codeVerifier }) {
        capturedVerifier = codeVerifier;
        return {
          accessToken: 'gho_test_access_token',
          refreshToken: null,
          expiresIn: 28800,
          scope: 'read:user user:email',
        };
      },
      async fetchIdentity() {
        return {
          githubId: '987654',
          login: 'octocat',
          name: 'The Octocat',
          avatarUrl: 'https://avatars.githubusercontent.com/u/583231',
          bio: 'Open source mascot',
          email: 'octocat@example.com',
          emailVerified: true,
        };
      },
    };

    const app = createApiApp({ authRepo: repo, githubFetcher: mockGitHubFetcher });

    // 1. Request authorize URL with PKCE S256
    const authInit = await request(app).get('/api/v1/auth/github?mode=json');
    expect(authInit.status).toBe(200);

    const authUrl = new URL(authInit.body.url as string);
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const codeChallenge = authUrl.searchParams.get('code_challenge')!;
    const state = authUrl.searchParams.get('state')!;
    expect(codeChallenge).toBeTruthy();
    expect(state).toBeTruthy();

    const initCookies = extractCookies(authInit.headers['set-cookie']);
    const stateNonce = initCookies['oauth_state_nonce'];
    expect(stateNonce).toBeTruthy();

    // 2. Reject callback with wrong nonce without consuming valid? Wait: invalid state/nonce returns 400
    const badNonceRes = await request(app)
      .get(`/api/v1/auth/github/callback?code=code_123&state=${encodeURIComponent(state)}`)
      .set('Cookie', 'oauth_state_nonce=tampered-nonce');
    expect(badNonceRes.status).toBe(400);

    // 3. Re-issue fresh OAuth state and complete full callback
    const freshInit = await request(app).get('/api/v1/auth/github?mode=json');
    const freshUrl = new URL(freshInit.body.url as string);
    const freshState = freshUrl.searchParams.get('state')!;
    const freshChallenge = freshUrl.searchParams.get('code_challenge')!;
    const freshCookies = extractCookies(freshInit.headers['set-cookie']);

    const cbRes = await request(app)
      .get(`/api/v1/auth/github/callback?code=gh_code_abc&state=${encodeURIComponent(freshState)}`)
      .set('Cookie', `oauth_state_nonce=${freshCookies['oauth_state_nonce']}`);

    expect(cbRes.status).toBe(200);
    expect(cbRes.text).toContain('OAUTH_AUTH_SUCCESS');

    // Verify PKCE codeVerifier matched S256 challenge sent to GitHub
    const recomputedChallenge = crypto
      .createHash('sha256')
      .update(capturedVerifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(recomputedChallenge).toBe(freshChallenge);

    // Verify session cookies allow authenticated /api/v1/auth/me
    const sessionCookies = extractCookies(cbRes.headers['set-cookie']);
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `devconnect_session=${sessionCookies['devconnect_session']}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.githubLinked).toBe(true);
    expect(meRes.body.user.username).toBe('octocat');

    // 4. Replaying same OAuth state must fail
    const replayRes = await request(app)
      .get(`/api/v1/auth/github/callback?code=gh_code_abc&state=${encodeURIComponent(freshState)}`)
      .set('Cookie', `oauth_state_nonce=${freshCookies['oauth_state_nonce']}`);
    expect(replayRes.status).toBe(400);

    // 5. Account takeover protection: GitHub email matching unverified email account returns 409
    await repo.createEmailUser({
      email: 'victim@example.com',
      passwordHash: '$argon2id$dummyhash',
      displayName: 'Victim User',
      username: 'victim',
    });

    const takeoverApp = createApiApp({
      authRepo: repo,
      githubFetcher: {
        ...mockGitHubFetcher,
        async fetchIdentity() {
          return {
            githubId: '555000',
            login: 'attacker',
            name: 'Attacker',
            avatarUrl: null,
            bio: null,
            email: 'victim@example.com',
            emailVerified: true,
          };
        },
      },
    });
    const takeoverInit = await request(takeoverApp).get('/api/v1/auth/github?mode=json');
    const takeoverUrl = new URL(takeoverInit.body.url as string);
    const takeoverCookies = extractCookies(takeoverInit.headers['set-cookie']);
    const takeoverCb = await request(takeoverApp)
      .get(
        `/api/v1/auth/github/callback?code=gh_code_xyz&state=${encodeURIComponent(
          takeoverUrl.searchParams.get('state')!,
        )}`,
      )
      .set('Cookie', `oauth_state_nonce=${takeoverCookies['oauth_state_nonce']}`);
    expect(takeoverCb.status).toBe(409);
    expect(takeoverCb.headers['content-type']).toContain('text/html');
  });

  it('enforces auth, CSRF, and 404 semantics on POST /api/v1/auth/github/unlink and wraps responses consistently', async () => {
    const repo = new InMemoryAuthRepository();
    const app = createApiApp({ authRepo: repo });

    // Unauthenticated unlink must fail with 401 and consistent error envelope
    const unauthRes = await request(app).post('/api/v1/auth/github/unlink');
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.success).toBe(false);
    expect(typeof unauthRes.body.message).toBe('string');
    expect(unauthRes.body.data).toBeNull();

    // Register email-only user
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'linus@example.com',
      password: 'StrongPassword123!',
      displayName: 'Linus T',
      username: 'linust',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.success).toBe(true);
    expect(reg.body.message).toBe('OK');
    expect(reg.body.data?.user?.username).toBe('linust');

    const cookies = extractCookies(reg.headers['set-cookie']);
    const csrfToken = reg.body.csrfToken as string;

    // Missing CSRF token must fail with 403
    const noCsrf = await request(app)
      .post('/api/v1/auth/github/unlink')
      .set('Cookie', `devconnect_session=${cookies['devconnect_session']}`);
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.success).toBe(false);

    // Unlinking when no GitHub account is linked returns 404
    const notLinked = await request(app)
      .post('/api/v1/auth/github/unlink')
      .set('Cookie', [
        `devconnect_session=${cookies['devconnect_session']}`,
        `devconnect_csrf=${cookies['devconnect_csrf']}`,
      ])
      .set('x-csrf-token', csrfToken);
    expect(notLinked.status).toBe(404);
    expect(notLinked.body.success).toBe(false);

    // Link GitHub to the user, then unlink cleanly
    await repo.upsertGitHubAccount({
      githubId: 'gh_9876',
      login: 'torvalds',
      name: 'Linus T',
      avatarUrl: null,
      bio: null,
      email: 'linus@example.com',
      emailVerified: true,
      accessToken: 'gho_test_token',
      refreshToken: null,
      scope: 'read:user',
      linkUserId: reg.body.user.id as string,
      expiresAt: null,
    });

    const unlinkRes = await request(app)
      .post('/api/v1/auth/github/unlink')
      .set('Cookie', [
        `devconnect_session=${cookies['devconnect_session']}`,
        `devconnect_csrf=${cookies['devconnect_csrf']}`,
      ])
      .set('x-csrf-token', csrfToken);
    expect(unlinkRes.status).toBe(200);
    expect(unlinkRes.body.success).toBe(true);
    expect(unlinkRes.body.githubLinked).toBe(false);
    expect(unlinkRes.body.user?.githubLinked).toBe(false);

    const meAfter = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `devconnect_session=${cookies['devconnect_session']}`);
    expect(meAfter.status).toBe(200);
    expect(meAfter.body.user.githubLinked).toBe(false);
    const activities = await repo.listUserActivities(reg.body.user.id as string);
    expect(activities.some((a) => a.type === 'PROFILE_UPDATED' && a.entityId === 'github')).toBe(
      true,
    );
  });
});
