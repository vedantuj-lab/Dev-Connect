import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type {
  FullDeveloperProfile,
  PortfolioProjectRecord,
  UserSkillSummary,
} from '../../../shared/src/types.ts';
import {
  calculateProfileCompletion,
  slugifySkill,
  slugifyTitle,
} from '../../../shared/src/validation.ts';
import { createApiApp } from '../app.ts';
import {
  buildOptimizedCloudinaryUrl,
  defaultCloudinaryUploader,
  type CloudinaryUploader,
} from '../lib/cloudinary.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';
import type {
  GitHubImportRepoInput,
  PortfolioRepository,
  ProfileUpdateInput,
  ProjectListFilter,
  ProjectUpsertInput,
} from '../repositories/portfolioRepository.ts';
import type { GitHubRepoFetcher } from './v1Projects.ts';

/**
 * Unified test-only in-memory repository implementing AuthRepository + PortfolioRepository
 * so real Express routes, Zod validation, JWT cookies, CSRF checks, multer + magic-byte
 * image inspection, ownership rules, and GitHub draft import run end-to-end via supertest.
 */
class InMemoryPlatformStore implements AuthRepository, PortfolioRepository {
  users = new Map<string, StoredUserRecord>();
  skillsMap = new Map<string, UserSkillSummary[]>();
  projectsMap = new Map<string, PortfolioProjectRecord>();
  private seq = 1;

  isReady(): boolean {
    return true;
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const normalized = email.toLowerCase().trim();
    for (const u of this.users.values()) {
      if (u.email === normalized) return u;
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
    const email = input.email.toLowerCase().trim();
    const username = input.username.toLowerCase().trim();
    for (const u of this.users.values()) {
      if (u.email === email) throw new ConflictError('Duplicate email');
      if (u.profile?.username === username) throw new ConflictError('Duplicate username');
    }

    const id = `user_${this.seq++}`;
    const record: StoredUserRecord = {
      id,
      email,
      passwordHash: input.passwordHash,
      emailVerified: true,
      tokenVersion: 1,
      createdAt: new Date(),
      profile: {
        username,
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
      userSkills: [],
      oauthAccounts: [],
    };
    this.users.set(id, record);
    this.skillsMap.set(id, []);
    return record;
  }

  async updateLastLogin(): Promise<void> {}
  async incrementTokenVersion(userId: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) user.tokenVersion += 1;
  }
  async upsertGitHubAccount(_input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error('Not used in this suite');
  }
  async listUserActivities() {
    return [];
  }

  private buildProfile(user: StoredUserRecord, viewerUserId?: string): FullDeveloperProfile {
    const p = user.profile!;
    const skills = this.skillsMap.get(user.id) ?? [];
    const isOwner = Boolean(viewerUserId && viewerUserId === user.id);
    const userProjects = Array.from(this.projectsMap.values()).filter(
      (proj) =>
        proj.ownerId === user.id &&
        (isOwner || (proj.visibility === 'PUBLIC' && proj.status === 'PUBLISHED')),
    );

    return {
      id: `prof_${user.id}`,
      userId: user.id,
      username: p.username,
      displayName: p.displayName,
      headline: p.headline,
      bio: p.bio,
      location: p.location,
      interests: p.interests,
      githubHandle: p.githubHandle,
      githubUrl: p.githubUrl,
      linkedinUrl: p.linkedinUrl,
      websiteUrl: p.websiteUrl,
      avatarUrl: p.avatarUrl,
      avatarPublicId: p.avatarPublicId,
      openToWork: p.openToWork,
      visibility: p.visibility,
      skills,
      featuredProjects: userProjects.filter((proj) => proj.featured),
      projects: userProjects,
      publishedArticles: [],
      connections: [],
      endorsements: [],
      profileCompletion: calculateProfileCompletion({
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        headline: p.headline,
        bio: p.bio,
        location: p.location,
        skillsCount: skills.length,
        interestsCount: p.interests.length,
        githubUrl: p.githubUrl,
        githubHandle: p.githubHandle,
        linkedinUrl: p.linkedinUrl,
        websiteUrl: p.websiteUrl,
      }),
      createdAt: user.createdAt.toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  async getFullProfile(
    identifier: string,
    viewerUserId?: string,
  ): Promise<FullDeveloperProfile | null> {
    let target: StoredUserRecord | undefined;
    const normalized = identifier.toLowerCase().trim();
    for (const u of this.users.values()) {
      if (u.id === identifier || u.profile?.username === normalized) {
        target = u;
        break;
      }
    }
    if (!target || !target.profile) return null;
    if (target.profile.visibility === 'PRIVATE' && viewerUserId !== target.id) {
      throw new ForbiddenError('This developer profile is set to private.');
    }
    return this.buildProfile(target, viewerUserId);
  }

  async updateOwnProfile(userId: string, input: ProfileUpdateInput): Promise<FullDeveloperProfile> {
    const user = this.users.get(userId);
    if (!user || !user.profile) throw new NotFoundError('Profile not found.');
    const normalizedUsername = input.username.toLowerCase().trim();
    for (const other of this.users.values()) {
      if (other.id !== userId && other.profile?.username === normalizedUsername) {
        throw new ConflictError('That username is already taken.');
      }
    }
    user.profile = {
      ...user.profile,
      username: normalizedUsername,
      displayName: input.displayName.trim(),
      headline: input.headline.trim() || null,
      bio: input.bio.trim() || null,
      location: input.location.trim() || null,
      interests: input.interests.map((i) => i.trim()).filter(Boolean),
      githubHandle: input.githubHandle.trim() || null,
      githubUrl: input.githubUrl.trim() || null,
      linkedinUrl: input.linkedinUrl.trim() || null,
      websiteUrl: input.websiteUrl.trim() || null,
      openToWork: input.openToWork,
      visibility: input.visibility,
    };
    return this.buildProfile(user, userId);
  }

  async updateOwnAvatar(
    userId: string,
    asset: { avatarUrl: string; avatarPublicId: string },
  ): Promise<FullDeveloperProfile> {
    const user = this.users.get(userId);
    if (!user || !user.profile) throw new NotFoundError('Profile not found.');
    user.profile.avatarUrl = asset.avatarUrl;
    user.profile.avatarPublicId = asset.avatarPublicId;
    return this.buildProfile(user, userId);
  }

  async addUserSkill(
    userId: string,
    input: { name: string; category?: string; proficiency?: number },
  ): Promise<UserSkillSummary[]> {
    const list = this.skillsMap.get(userId) ?? [];
    const slug = slugifySkill(input.name);
    if (list.some((s) => s.slug === slug)) {
      throw new ConflictError('Skill already exists');
    }
    list.push({
      id: `uskill_${this.seq++}`,
      skillId: `skill_${slug}`,
      name: input.name.trim(),
      slug,
      category: input.category?.trim() || null,
      proficiency: input.proficiency ?? 4,
      endorsementCount: 0,
    });
    this.skillsMap.set(userId, list);
    return list;
  }

  async removeUserSkill(userId: string, skillIdOrSlug: string): Promise<UserSkillSummary[]> {
    const list = this.skillsMap.get(userId) ?? [];
    const idx = list.findIndex(
      (s) => s.id === skillIdOrSlug || s.skillId === skillIdOrSlug || s.slug === skillIdOrSlug,
    );
    if (idx === -1) throw new NotFoundError('Skill not found.');
    list.splice(idx, 1);
    this.skillsMap.set(userId, list);
    return list;
  }

  async listProjects(filter: ProjectListFilter): Promise<PortfolioProjectRecord[]> {
    const viewer = filter.viewerUserId;
    return Array.from(this.projectsMap.values()).filter((p) => {
      const isOwner = Boolean(viewer && p.ownerId === viewer);
      if (filter.ownerId && p.ownerId !== filter.ownerId) return false;
      if (filter.featuredOnly && !p.featured) return false;
      if (filter.status && isOwner && p.status !== filter.status) return false;
      if (!isOwner && (p.visibility === 'PRIVATE' || p.status !== 'PUBLISHED')) return false;
      if (filter.tech?.trim()) {
        const needle = filter.tech.trim().toLowerCase();
        if (!p.techStack.some((t) => t.toLowerCase().includes(needle))) return false;
      }
      return true;
    });
  }

  async getProjectById(
    projectId: string,
    viewerUserId?: string,
  ): Promise<PortfolioProjectRecord | null> {
    const p = this.projectsMap.get(projectId) ?? null;
    if (!p) return null;
    const isOwner = Boolean(viewerUserId && viewerUserId === p.ownerId);
    if (!isOwner && (p.visibility === 'PRIVATE' || p.status !== 'PUBLISHED')) {
      throw new ForbiddenError('Forbidden');
    }
    return p;
  }

  async createProject(ownerId: string, input: ProjectUpsertInput): Promise<PortfolioProjectRecord> {
    const owner = this.users.get(ownerId)!;
    const id = `proj_${this.seq++}`;
    const now = new Date().toISOString();
    const record: PortfolioProjectRecord = {
      id,
      ownerId,
      ownerUsername: owner.profile!.username,
      ownerDisplayName: owner.profile!.displayName,
      title: input.title.trim(),
      slug: slugifyTitle(input.title),
      summary: input.summary.trim(),
      description: input.description.trim() || null,
      repositoryUrl: input.repositoryUrl.trim() || null,
      liveUrl: input.liveUrl.trim() || null,
      imageUrl: input.imageUrl?.trim() || null,
      imagePublicId: input.imagePublicId?.trim() || null,
      techStack: input.techStack,
      status: input.status,
      visibility: input.visibility,
      featured: input.featured,
      githubRepoId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.projectsMap.set(id, record);
    return record;
  }

  async updateProject(
    projectId: string,
    actorUserId: string,
    input: ProjectUpsertInput,
  ): Promise<PortfolioProjectRecord> {
    const existing = this.projectsMap.get(projectId);
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only edit projects that you own.');
    }
    const updated: PortfolioProjectRecord = {
      ...existing,
      title: input.title.trim(),
      summary: input.summary.trim(),
      description: input.description.trim() || null,
      repositoryUrl: input.repositoryUrl.trim() || null,
      liveUrl: input.liveUrl.trim() || null,
      techStack: input.techStack,
      status: input.status,
      visibility: input.visibility,
      featured: input.featured,
      updatedAt: new Date().toISOString(),
    };
    this.projectsMap.set(projectId, updated);
    return updated;
  }

  async setProjectFeatured(
    projectId: string,
    actorUserId: string,
    featured: boolean,
  ): Promise<PortfolioProjectRecord> {
    const existing = this.projectsMap.get(projectId);
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only feature or unfeature projects that you own.');
    }
    const updated = { ...existing, featured, updatedAt: new Date().toISOString() };
    this.projectsMap.set(projectId, updated);
    return updated;
  }

  async updateProjectImage(
    projectId: string,
    actorUserId: string,
    asset: { imageUrl: string; imagePublicId: string },
  ): Promise<PortfolioProjectRecord> {
    const existing = this.projectsMap.get(projectId);
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only upload images to projects that you own.');
    }
    const updated = {
      ...existing,
      imageUrl: asset.imageUrl,
      imagePublicId: asset.imagePublicId,
      updatedAt: new Date().toISOString(),
    };
    this.projectsMap.set(projectId, updated);
    return updated;
  }

  async deleteProject(projectId: string, actorUserId: string): Promise<void> {
    const existing = this.projectsMap.get(projectId);
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only delete projects that you own.');
    }
    this.projectsMap.delete(projectId);
  }

  async importGitHubRepository(
    ownerId: string,
    repo: GitHubImportRepoInput,
  ): Promise<PortfolioProjectRecord> {
    for (const proj of this.projectsMap.values()) {
      if (proj.ownerId === ownerId && proj.githubRepoId === repo.githubRepoId) {
        throw new ConflictError('Already imported.');
      }
    }
    const owner = this.users.get(ownerId)!;
    const id = `proj_${this.seq++}`;
    const now = new Date().toISOString();
    const stack = Array.from(
      new Set([
        ...(repo.language ? [repo.language] : []),
        ...(repo.topics ?? []),
      ]),
    );
    const record: PortfolioProjectRecord = {
      id,
      ownerId,
      ownerUsername: owner.profile!.username,
      ownerDisplayName: owner.profile!.displayName,
      title: repo.name,
      slug: slugifyTitle(repo.name),
      summary:
        repo.description && repo.description.length >= 10
          ? repo.description
          : `Imported from GitHub repository ${repo.name}.`,
      description: repo.description || null,
      repositoryUrl: repo.htmlUrl,
      liveUrl: repo.homepage || null,
      imageUrl: null,
      imagePublicId: null,
      techStack: stack.length ? stack : ['GitHub'],
      status: 'DRAFT',
      visibility: 'PRIVATE',
      featured: false,
      githubRepoId: repo.githubRepoId,
      createdAt: now,
      updatedAt: now,
    };
    this.projectsMap.set(id, record);
    return record;
  }

  async getUserGitHubContext(userId: string) {
    const u = this.users.get(userId);
    return {
      accessToken: null,
      githubHandle: u?.profile?.githubHandle ?? null,
    };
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
    parsed[pair.slice(0, eqIndex).trim()] = decodeURIComponent(pair.slice(eqIndex + 1).trim());
  }
  return parsed;
}

// Valid 1x1 PNG binary buffer (real magic header + IHDR chunk)
const VALID_PNG_BUFFER = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]),
]);

async function registerTestUser(
  app: ReturnType<typeof createApiApp>,
  user: { email: string; username: string; displayName: string },
) {
  const res = await request(app).post('/api/v1/auth/register').send({
    ...user,
    password: 'StrongPassword123!',
  });
  expect(res.status).toBe(201);
  const cookies = extractCookies(res.headers['set-cookie']);
  return {
    id: res.body.user.id as string,
    csrf: res.body.csrfToken as string,
    cookieHeader: `devconnect_session=${cookies['devconnect_session']}; devconnect_csrf=${cookies['devconnect_csrf']}`,
  };
}

describe('Developer Profiles, Portfolio Projects, Cloudinary Uploads & GitHub Import', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'test-secret-key-profiles-portfolios-32chars';
    process.env['APP_URL'] = 'http://localhost:3000';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('persists profile edits, skills add/remove, completion calculation, and blocks unauthorized profile edits', async () => {
    const store = new InMemoryPlatformStore();
    const app = createApiApp({ authRepo: store, portfolioRepo: store, rateLimitMax: 50 });

    const alice = await registerTestUser(app, {
      email: 'alice@dev.io',
      username: 'alice_eng',
      displayName: 'Alice Chen',
    });
    const bob = await registerTestUser(app, {
      email: 'bob@dev.io',
      username: 'bob_ops',
      displayName: 'Bob Patel',
    });

    // 1. Update own profile
    const updateRes = await request(app)
      .put('/api/v1/profiles/me')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({
        username: 'alice_eng',
        displayName: 'Alice Chen',
        headline: 'Principal Systems Architect',
        bio: 'Building resilient distributed databases and observability pipelines.',
        location: 'San Francisco, CA',
        interests: ['Distributed Consensus', 'Rust'],
        githubHandle: 'alicechen',
        githubUrl: 'https://github.com/alicechen',
        linkedinUrl: 'https://linkedin.com/in/alicechen',
        websiteUrl: 'https://alicechen.dev',
        openToWork: true,
        visibility: 'PUBLIC',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.profile.headline).toBe('Principal Systems Architect');
    expect(updateRes.body.profile.linkedinUrl).toBe('https://linkedin.com/in/alicechen');
    expect(updateRes.body.profile.interests).toEqual(['Distributed Consensus', 'Rust']);

    // 2. Add & remove skills
    const addSkill = await request(app)
      .post('/api/v1/profiles/me/skills')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({ name: 'PostgreSQL', category: 'Database', proficiency: 5 });
    expect(addSkill.status).toBe(201);
    expect(addSkill.body.skills).toHaveLength(1);
    const addedSkillId = addSkill.body.skills[0].id as string;

    const getRes = await request(app).get('/api/v1/profiles/alice_eng');
    expect(getRes.status).toBe(200);
    expect(getRes.body.profile.skills[0].name).toBe('PostgreSQL');
    expect(getRes.body.profile.profileCompletion.score).toBe(88); // 7/8 (missing avatar)

    const delSkill = await request(app)
      .delete(`/api/v1/profiles/me/skills/${addedSkillId}`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf);
    expect(delSkill.status).toBe(200);
    expect(delSkill.body.skills).toHaveLength(0);

    // 3. Unauthorized attempt: Bob tries to edit Alice's profile
    const unauthorizedEdit = await request(app)
      .put(`/api/v1/profiles/${alice.id}`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrf)
      .send({
        username: 'alice_eng',
        displayName: 'Hacked Alice',
        headline: 'Compromised',
        bio: '',
        location: '',
        interests: [],
        githubHandle: '',
        githubUrl: '',
        linkedinUrl: '',
        websiteUrl: '',
        openToWork: false,
        visibility: 'PUBLIC',
      });
    expect(unauthorizedEdit.status).toBe(403);
    expect(unauthorizedEdit.body.code).toBe('FORBIDDEN');

    const verifyUnchanged = await request(app).get('/api/v1/profiles/alice_eng');
    expect(verifyUnchanged.body.profile.displayName).toBe('Alice Chen');
  });

  it('validates image magic bytes and 2MB size limit, stores optimized Cloudinary references, and hides secrets', async () => {
    const store = new InMemoryPlatformStore();
    const mockUploader: CloudinaryUploader = {
      async uploadImage({ kind, folder }) {
        const rawUrl = `https://res.cloudinary.com/demo-cloud/image/upload/v123/devconnect/${folder}/img1.png`;
        return {
          url: buildOptimizedCloudinaryUrl(rawUrl, kind),
          publicId: `devconnect/${folder}/img1`,
          width: 512,
          height: 512,
          format: 'png',
          bytes: VALID_PNG_BUFFER.length,
        };
      },
    };

    const app = createApiApp({
      authRepo: store,
      portfolioRepo: store,
      cloudinaryUploader: mockUploader,
      rateLimitMax: 50,
    });

    const alice = await registerTestUser(app, {
      email: 'alice@media.io',
      username: 'alicemedia',
      displayName: 'Alice Media',
    });

    // 1. Disguised SVG/script file claiming image/png -> 400 INVALID_IMAGE_FILE
    const svgPayload = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');
    const badMimeUpload = await request(app)
      .post('/api/v1/profiles/me/avatar')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .attach('image', svgPayload, { filename: 'evil.png', contentType: 'image/png' });
    expect(badMimeUpload.status).toBe(400);
    expect(badMimeUpload.body.code).toBe('INVALID_IMAGE_FILE');

    // 2. Oversized > 2 MB PNG buffer -> 413 FILE_TOO_LARGE
    const oversized = Buffer.concat([VALID_PNG_BUFFER, Buffer.alloc(2 * 1024 * 1024 + 100)]);
    const oversizedUpload = await request(app)
      .post('/api/v1/profiles/me/avatar')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .attach('image', oversized, { filename: 'huge.png', contentType: 'image/png' });
    expect(oversizedUpload.status).toBe(413);
    expect(oversizedUpload.body.code).toBe('FILE_TOO_LARGE');

    // 3. Valid <= 2 MB PNG upload succeeds and persists optimized URL in PostgreSQL
    const validUpload = await request(app)
      .post('/api/v1/profiles/me/avatar')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .attach('image', VALID_PNG_BUFFER, { filename: 'avatar.png', contentType: 'image/png' });
    expect(validUpload.status).toBe(200);
    expect(validUpload.body.asset.url).toContain('f_auto,q_auto:good,w_512,h_512,c_fill,g_face');
    expect(validUpload.body.profile.avatarPublicId).toBe('devconnect/avatars/img1');

    // 4. Real default uploader fails cleanly with 501 when Cloudinary secrets are absent
    delete process.env['CLOUDINARY_CLOUD_NAME'];
    delete process.env['CLOUDINARY_API_KEY'];
    delete process.env['CLOUDINARY_API_SECRET'];
    const unconfiguredApp = createApiApp({
      authRepo: store,
      portfolioRepo: store,
      cloudinaryUploader: defaultCloudinaryUploader,
    });
    const unconfRes = await request(unconfiguredApp)
      .post('/api/v1/uploads/image')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .attach('image', VALID_PNG_BUFFER, { filename: 'cover.png', contentType: 'image/png' });
    expect(unconfRes.status).toBe(501);
    expect(unconfRes.body.code).toBe('INTEGRATION_NOT_CONFIGURED');
    expect(JSON.stringify(unconfRes.body)).not.toContain('CLOUDINARY_API_SECRET_VALUE');
  });

  it('handles full Project CRUD, technology filtering, featuring, ownership checks, and editable draft GitHub imports', async () => {
    const store = new InMemoryPlatformStore();
    const mockRepoFetcher: GitHubRepoFetcher = {
      async listRepositories() {
        return [
          {
            id: '777888',
            name: 'pg-vector-indexer',
            fullName: 'alice/pg-vector-indexer',
            description: 'High-throughput HNSW embedding indexer built in Rust and PostgreSQL.',
            htmlUrl: 'https://github.com/alice/pg-vector-indexer',
            homepage: 'https://pgvector.example.dev',
            topics: ['postgresql', 'rust'],
            language: 'Rust',
            stargazersCount: 42,
            updatedAt: '2026-12-20T00:00:00Z',
            private: false,
          },
        ];
      },
    };
    const mockUploader: CloudinaryUploader = {
      async uploadImage({ kind, folder }) {
        const rawUrl = `https://res.cloudinary.com/demo-cloud/image/upload/v9/devconnect/${folder}/cover.png`;
        return {
          url: buildOptimizedCloudinaryUrl(rawUrl, kind),
          publicId: `devconnect/${folder}/cover`,
          width: 1280,
          height: 720,
          format: 'png',
          bytes: VALID_PNG_BUFFER.length,
        };
      },
    };

    const app = createApiApp({
      authRepo: store,
      portfolioRepo: store,
      githubRepoFetcher: mockRepoFetcher,
      cloudinaryUploader: mockUploader,
      rateLimitMax: 50,
    });

    const alice = await registerTestUser(app, {
      email: 'alice@proj.io',
      username: 'aliceproj',
      displayName: 'Alice Proj',
    });
    const bob = await registerTestUser(app, {
      email: 'bob@proj.io',
      username: 'bobproj',
      displayName: 'Bob Proj',
    });

    // 1. Create two projects
    const create1 = await request(app)
      .post('/api/v1/projects')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({
        title: 'Realtime Telemetry Engine',
        summary: 'Low-latency stream aggregator handling 50k events/sec.',
        description: 'Detailed architecture writeup for partitioned ingestion.',
        repositoryUrl: 'https://github.com/alice/telemetry',
        liveUrl: 'https://telemetry.alice.dev',
        techStack: ['TypeScript', 'PostgreSQL', 'Socket.IO'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: false,
      });
    expect(create1.status).toBe(201);
    const projectId = create1.body.project.id as string;

    await request(app)
      .post('/api/v1/projects')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({
        title: 'React Design System',
        summary: 'Accessible dark-navy UI component library for engineering portals.',
        description: '',
        techStack: ['React', 'Tailwind CSS'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: false,
      });

    // 2. Technology filter
    const filtered = await request(app).get('/api/v1/projects?tech=PostgreSQL');
    expect(filtered.status).toBe(200);
    expect(filtered.body.projects).toHaveLength(1);
    expect(filtered.body.projects[0].title).toBe('Realtime Telemetry Engine');

    // 3. Feature project
    const featRes = await request(app)
      .patch(`/api/v1/projects/${projectId}/feature`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({ featured: true });
    expect(featRes.status).toBe(200);
    expect(featRes.body.project.featured).toBe(true);

    // 4. Attach project cover image via Cloudinary
    const imgRes = await request(app)
      .post(`/api/v1/projects/${projectId}/image`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .attach('image', VALID_PNG_BUFFER, { filename: 'cover.png', contentType: 'image/png' });
    expect(imgRes.status).toBe(200);
    expect(imgRes.body.project.imagePublicId).toBe('devconnect/projects/cover');

    // 5. Unauthorized edits / feature / upload / delete by Bob must fail with 403
    const bobEdit = await request(app)
      .put(`/api/v1/projects/${projectId}`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrf)
      .send({
        title: 'Hijacked',
        summary: 'Attempted unauthorized overwrite.',
        techStack: ['Malware'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: false,
      });
    expect(bobEdit.status).toBe(403);

    const bobFeature = await request(app)
      .patch(`/api/v1/projects/${projectId}/feature`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrf)
      .send({ featured: false });
    expect(bobFeature.status).toBe(403);

    const bobImage = await request(app)
      .post(`/api/v1/projects/${projectId}/image`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrf)
      .attach('image', VALID_PNG_BUFFER, { filename: 'evil.png', contentType: 'image/png' });
    expect(bobImage.status).toBe(403);

    const bobDelete = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrf);
    expect(bobDelete.status).toBe(403);

    // 6. GitHub Repository Import -> must be saved as DRAFT & PRIVATE (never auto-published) and remain editable
    const ghReposRes = await request(app)
      .get('/api/v1/github/repositories?username=alice')
      .set('Cookie', alice.cookieHeader);
    expect(ghReposRes.status).toBe(200);
    expect(ghReposRes.body.repositories).toHaveLength(1);

    const importedRes = await request(app)
      .post('/api/v1/projects/import-github')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({
        githubRepoId: ghReposRes.body.repositories[0].id,
        name: ghReposRes.body.repositories[0].name,
        description: ghReposRes.body.repositories[0].description,
        htmlUrl: ghReposRes.body.repositories[0].htmlUrl,
        homepage: ghReposRes.body.repositories[0].homepage,
        topics: ghReposRes.body.repositories[0].topics,
        language: ghReposRes.body.repositories[0].language,
      });
    expect(importedRes.status).toBe(201);
    expect(importedRes.body.project.status).toBe('DRAFT');
    expect(importedRes.body.project.visibility).toBe('PRIVATE');
    expect(importedRes.body.project.featured).toBe(false);

    const importedId = importedRes.body.project.id as string;

    // Imported draft is invisible to public viewers until published
    const publicProjectsBefore = await request(app).get('/api/v1/projects');
    expect(publicProjectsBefore.body.projects.some((p: PortfolioProjectRecord) => p.id === importedId)).toBe(false);

    // Owner edits the imported draft and publishes it
    const editImported = await request(app)
      .put(`/api/v1/projects/${importedId}`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf)
      .send({
        title: 'PG Vector Indexer (Production)',
        summary: 'Customized summary after importing from GitHub.',
        description: 'Added benchmarks and deployment architecture.',
        repositoryUrl: 'https://github.com/alice/pg-vector-indexer',
        liveUrl: 'https://pgvector.example.dev',
        techStack: ['Rust', 'PostgreSQL', 'HNSW'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: true,
      });
    expect(editImported.status).toBe(200);
    expect(editImported.body.project.status).toBe('PUBLISHED');
    expect(editImported.body.project.title).toBe('PG Vector Indexer (Production)');

    // 7. Owner deletes project and confirms 404 afterwards
    const delRes = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrf);
    expect(delRes.status).toBe(200);

    const afterDelete = await request(app).get(`/api/v1/projects/${projectId}`);
    expect(afterDelete.status).toBe(404);
  });
});
