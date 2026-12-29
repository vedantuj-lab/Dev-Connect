import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { createApiApp } from '../app.ts';
import {
  getCookieBaseOptions,
  getPrimaryFrontendOrigin,
  isAllowedSocketOrigin,
} from '../lib/oauthHelpers.ts';
import { requireCsrf } from '../middleware/csrf.ts';
import {
  ConflictError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';

class AuditAuthRepo implements AuthRepository {
  private users = new Map<string, StoredUserRecord>();
  private seq = 1;

  isReady(): boolean {
    return true;
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const normalized = email.toLowerCase().trim();
    for (const user of this.users.values()) {
      if (user.email === normalized) return user;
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
    for (const user of this.users.values()) {
      if (user.email === normalizedEmail || user.profile?.username === normalizedUsername) {
        throw new ConflictError('Duplicate account');
      }
    }
    const id = `audit_u_${this.seq++}`;
    const record: StoredUserRecord = {
      id,
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      emailVerified: false,
      tokenVersion: 1,
      createdAt: new Date(),
      profile: {
        username: normalizedUsername,
        displayName: input.displayName,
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
    return record;
  }

  async updateLastLogin(): Promise<void> {}

  async incrementTokenVersion(userId: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) u.tokenVersion += 1;
  }

  async upsertGitHubAccount(_input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error('Not used in audit security suite');
  }

  async listUserActivities() {
    return [];
  }
}

function parseCookies(setCookie: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const out: Record<string, string> = {};
  for (const line of list) {
    const [pair] = line.split(';');
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    out[pair.slice(0, eq).trim()] = decodeURIComponent(pair.slice(eq + 1).trim());
  }
  return out;
}

describe('Security audit hardening, CORS, CSRF parsing, upload auth & invalid payloads', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'audit-security-jwt-secret-32chars-minimum';
    process.env['APP_URL'] = 'http://localhost:3000';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('rejects malformed JSON bodies cleanly with 400 INVALID_JSON instead of HTML error responses', async () => {
    const app = createApiApp({ authRepo: new AuditAuthRepo() });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken-json');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
  });

  it('rejects malformed Origin headers cleanly (403) without uncaught URL parsing 500 crashes', async () => {
    const repo = new AuditAuthRepo();
    const app = createApiApp({ authRepo: repo, rateLimitMax: 20 });

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'origin-check@example.com',
      password: 'StrongPassword123!',
      displayName: 'Origin Tester',
      username: 'origintester',
    });
    expect(reg.status).toBe(201);
    const cookies = parseCookies(reg.headers['set-cookie']);
    const cookieHeader = `devconnect_session=${cookies['devconnect_session']}; devconnect_csrf=${cookies['devconnect_csrf']}`;

    // Malformed Origin triggers API CORS denial (403) instead of uncaught URL TypeError
    const malformedRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'not-a-valid-url')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', cookies['devconnect_csrf']!);
    expect(malformedRes.status).toBe(403);

    // Null origin also rejected cleanly
    const nullOriginRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'null')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', cookies['devconnect_csrf']!);
    expect(nullOriginRes.status).toBe(403);
  });

  it('requires authentication and CSRF on /api/uploads/cloudinary-signature and enforces devconnect/ prefix', async () => {
    process.env['CLOUDINARY_CLOUD_NAME'] = 'demo-cloud';
    process.env['CLOUDINARY_API_KEY'] = '123456789';
    process.env['CLOUDINARY_API_SECRET'] = 'super-secret-cloudinary';

    const repo = new AuditAuthRepo();
    const app = createApiApp({ authRepo: repo, rateLimitMax: 20 });

    // 1. Unauthenticated caller must get 401 UNAUTHORIZED
    const unauth = await request(app)
      .post('/api/uploads/cloudinary-signature')
      .send({ folder: 'avatars' });
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe('UNAUTHORIZED');

    // 2. Register and authenticate
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'uploader@example.com',
      password: 'StrongPassword123!',
      displayName: 'Uploader Dev',
      username: 'uploaderdev',
    });
    const cookies = parseCookies(reg.headers['set-cookie']);
    const cookieHeader = `devconnect_session=${cookies['devconnect_session']}; devconnect_csrf=${cookies['devconnect_csrf']}`;

    // 3. Authenticated without CSRF header -> 403
    const noCsrf = await request(app)
      .post('/api/uploads/cloudinary-signature')
      .set('Cookie', cookieHeader)
      .send({ folder: 'avatars' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_TOKEN_INVALID');

    // 4. Valid auth + CSRF -> real signature with forced devconnect/ namespace
    const signed = await request(app)
      .post('/api/uploads/cloudinary-signature')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', cookies['devconnect_csrf']!)
      .send({ folder: '../../avatars!' });
    expect(signed.status).toBe(200);
    expect(signed.body.folder).toBe('devconnect/avatars');
    expect(typeof signed.body.signature).toBe('string');
    expect(signed.body.signature).toHaveLength(40);
  });

  it('validates Socket.IO and legacy GitHub OAuth PKCE & origin restrictions', async () => {
    delete process.env['APP_URL'];
    expect(isAllowedSocketOrigin(undefined)).toBe(true);
    expect(isAllowedSocketOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedSocketOrigin('http://127.0.0.1:5173')).toBe(true);
    expect(isAllowedSocketOrigin('https://evil.example')).toBe(false);
    expect(isAllowedSocketOrigin('null')).toBe(false);

    process.env['APP_URL'] = 'https://devconnect.example';
    expect(isAllowedSocketOrigin('https://devconnect.example')).toBe(true);
    expect(isAllowedSocketOrigin('http://localhost:3000')).toBe(false);

    process.env['GITHUB_CLIENT_ID'] = 'legacy-gh-id';
    const app = createApiApp({ authRepo: new AuditAuthRepo() });
    const legacyUrlRes = await request(app).get('/api/auth/github/url');
    expect(legacyUrlRes.status).toBe(200);
    const parsedUrl = new URL(legacyUrlRes.body.url as string);
    expect(parsedUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsedUrl.searchParams.get('code_challenge')).toBeTruthy();

    // Disallowed cross-origin on /api returns 403 CORS_FORBIDDEN
    const badCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://attacker.example');
    expect(badCors.status).toBe(403);
    expect(badCors.body.code).toBe('CORS_FORBIDDEN');

    // Direct requireCsrf check ensures malformed Origin never triggers HTTP 500
    const csrfOnlyApp = express();
    csrfOnlyApp.use(cookieParser());
    csrfOnlyApp.post('/protected', requireCsrf, (_req, res) => res.json({ ok: true }));
    const csrfMalformed = await request(csrfOnlyApp)
      .post('/protected')
      .set('Origin', 'not-a-valid-url')
      .set('Cookie', 'devconnect_csrf=token123')
      .set('X-CSRF-Token', 'token123');
    expect(csrfMalformed.status).toBe(403);
    expect(csrfMalformed.body.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('allows configured FRONTEND_URL and CORS_ORIGINS for Vercel-to-Railway split deployment and exposes health check', async () => {
    delete process.env['DATABASE_URL'];
    process.env['APP_URL'] = 'https://devconnect-api.example';
    process.env['FRONTEND_URL'] = 'https://devconnect-web.example';
    process.env['CORS_ORIGINS'] = 'https://preview.devconnect-web.example';

    expect(getPrimaryFrontendOrigin()).toBe('https://devconnect-web.example');
    expect(getCookieBaseOptions()).toEqual({
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    expect(isAllowedSocketOrigin('https://devconnect-web.example')).toBe(true);
    expect(isAllowedSocketOrigin('https://preview.devconnect-web.example')).toBe(true);

    const app = createApiApp({ authRepo: new AuditAuthRepo() });
    const healthRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://devconnect-web.example');

    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['access-control-allow-origin']).toBe('https://devconnect-web.example');
    expect(healthRes.headers['access-control-allow-credentials']).toBe('true');
    expect(healthRes.body.ok).toBe(true);
    expect(healthRes.body.status).toBe('healthy');
    expect(healthRes.body.service).toBe('devconnect-pro-api');
    expect(healthRes.body.database).toBe('unconfigured');
    expect(typeof healthRes.body.timestamp).toBe('string');
  });
});
