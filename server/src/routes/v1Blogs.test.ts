import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type {
  BlogPostRecord,
  FullDeveloperProfile,
  PortfolioProjectRecord,
  UserSkillSummary,
} from '../../../shared/src/types.ts';
import {
  calculateProfileCompletion,
  estimateReadingTimeMinutes,
  slugifySkill,
  slugifyTitle,
} from '../../../shared/src/validation.ts';
import { createApiApp } from '../app.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';
import type {
  BlogListFilter,
  BlogRepository,
  BlogUpsertInput,
} from '../repositories/blogRepository.ts';
import type {
  GitHubImportRepoInput,
  PortfolioRepository,
  ProfileUpdateInput,
  ProjectListFilter,
  ProjectUpsertInput,
} from '../repositories/portfolioRepository.ts';

class InMemoryBlogPlatformStore
  implements AuthRepository, PortfolioRepository, BlogRepository
{
  users = new Map<string, StoredUserRecord>();
  blogs = new Map<string, BlogPostRecord>();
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
        headline: 'Distributed Systems Engineer',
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
    return record;
  }

  async updateLastLogin(): Promise<void> {}
  async incrementTokenVersion(): Promise<void> {}
  async upsertGitHubAccount(_input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error('Unused');
  }
  async listUserActivities() {
    return [];
  }

  // PortfolioRepository minimal methods + publishedArticles profile projection
  async getFullProfile(
    identifier: string,
    viewerUserId?: string,
  ): Promise<FullDeveloperProfile | null> {
    const user = Array.from(this.users.values()).find(
      (u) => u.id === identifier || u.profile?.username === identifier.toLowerCase().trim(),
    );
    if (!user || !user.profile) return null;
    if (user.profile.visibility === 'PRIVATE' && viewerUserId !== user.id) {
      throw new ForbiddenError('Private profile');
    }
    const publishedArticles = Array.from(this.blogs.values())
      .filter((b) => b.authorId === user.id && b.status === 'PUBLISHED')
      .map((b) => ({
        id: b.id,
        title: b.title,
        slug: b.slug,
        excerpt: b.summary,
        readingTimeMinutes: b.readingTimeMinutes,
        tags: b.tags,
        publishedAt: b.publishedAt,
      }));

    return {
      id: user.id,
      userId: user.id,
      username: user.profile.username,
      displayName: user.profile.displayName,
      headline: user.profile.headline,
      bio: user.profile.bio,
      location: user.profile.location,
      interests: [],
      githubHandle: null,
      githubUrl: null,
      linkedinUrl: null,
      websiteUrl: null,
      avatarUrl: null,
      avatarPublicId: null,
      openToWork: true,
      visibility: user.profile.visibility,
      skills: [],
      featuredProjects: [],
      projects: [],
      publishedArticles,
      connections: [],
      endorsements: [],
      profileCompletion: calculateProfileCompletion({
        displayName: user.profile.displayName,
        headline: user.profile.headline,
        skillsCount: 0,
        interestsCount: 0,
      }),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.createdAt.toISOString(),
    };
  }
  async updateOwnProfile(_userId: string, _input: ProfileUpdateInput): Promise<FullDeveloperProfile> {
    throw new Error('Unused');
  }
  async updateOwnAvatar(): Promise<FullDeveloperProfile> {
    throw new Error('Unused');
  }
  async addUserSkill(): Promise<UserSkillSummary[]> {
    return [];
  }
  async removeUserSkill(): Promise<UserSkillSummary[]> {
    return [];
  }
  async listProjects(_filter: ProjectListFilter): Promise<PortfolioProjectRecord[]> {
    return [];
  }
  async getProjectById(): Promise<PortfolioProjectRecord | null> {
    return null;
  }
  async createProject(_ownerId: string, _input: ProjectUpsertInput): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async updateProject(): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async setProjectFeatured(): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async updateProjectImage(): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async deleteProject(): Promise<void> {}
  async importGitHubRepository(
    _ownerId: string,
    _repo: GitHubImportRepoInput,
  ): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async getUserGitHubContext() {
    return { accessToken: null, githubHandle: null };
  }

  // BlogRepository methods
  private uniqueSlug(title: string, explicitSlug?: string, excludeId?: string): string {
    if (explicitSlug?.trim()) {
      const normalized = slugifyTitle(explicitSlug);
      for (const b of this.blogs.values()) {
        if (b.slug === normalized && b.id !== excludeId) {
          throw new ConflictError(`An article with slug "${normalized}" already exists.`);
        }
      }
      return normalized;
    }
    const base = slugifyTitle(title);
    let candidate = base;
    let i = 1;
    while (
      Array.from(this.blogs.values()).some((b) => b.slug === candidate && b.id !== excludeId)
    ) {
      i += 1;
      candidate = `${base}-${i}`;
    }
    return candidate;
  }

  async listBlogs(filter: BlogListFilter): Promise<BlogPostRecord[]> {
    const q = filter.q?.trim().toLowerCase();
    const tag = filter.tag?.trim().toLowerCase();

    return Array.from(this.blogs.values())
      .filter((b) => {
        if (filter.mine && filter.viewerUserId) {
          if (b.authorId !== filter.viewerUserId) return false;
          if (filter.status && b.status !== filter.status) return false;
        } else {
          if (b.status !== 'PUBLISHED') return false;
          if (filter.authorId && b.authorId !== filter.authorId) return false;
        }
        if (
          tag &&
          !b.tags.some((t) => t.toLowerCase() === tag || slugifySkill(t) === slugifySkill(tag))
        ) {
          return false;
        }
        if (q) {
          const blob = `${b.title} ${b.summary} ${b.content} ${b.tags.join(' ')}`.toLowerCase();
          if (!blob.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getBlogByIdOrSlug(
    identifier: string,
    viewerUserId?: string,
  ): Promise<BlogPostRecord | null> {
    const found = Array.from(this.blogs.values()).find(
      (b) => b.id === identifier || b.slug === identifier,
    );
    if (!found) return null;
    if (found.status === 'DRAFT' && found.authorId !== viewerUserId) {
      throw new ForbiddenError('This article is an unpublished draft.');
    }
    return found;
  }

  async createBlog(authorId: string, input: BlogUpsertInput): Promise<BlogPostRecord> {
    const author = this.users.get(authorId);
    const id = `blog_${this.seq++}`;
    const now = new Date().toISOString();
    const record: BlogPostRecord = {
      id,
      authorId,
      authorUsername: author?.profile?.username ?? 'developer',
      authorDisplayName: author?.profile?.displayName ?? 'Developer',
      authorHeadline: author?.profile?.headline ?? null,
      authorAvatarUrl: author?.profile?.avatarUrl ?? null,
      title: input.title.trim(),
      slug: this.uniqueSlug(input.title, input.slug),
      summary: input.summary.trim(),
      content: input.content,
      tags: input.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8),
      readingTimeMinutes: estimateReadingTimeMinutes(input.content),
      status: input.status,
      publishedAt: input.status === 'PUBLISHED' ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    this.blogs.set(id, record);
    return record;
  }

  async updateBlog(
    blogId: string,
    actorUserId: string,
    input: BlogUpsertInput,
  ): Promise<BlogPostRecord> {
    const existing = this.blogs.get(blogId);
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only edit technical articles that you authored.');
    }
    const now = new Date().toISOString();
    const updated: BlogPostRecord = {
      ...existing,
      title: input.title.trim(),
      slug: input.slug?.trim()
        ? this.uniqueSlug(input.title, input.slug, blogId)
        : existing.title !== input.title.trim()
          ? this.uniqueSlug(input.title, undefined, blogId)
          : existing.slug,
      summary: input.summary.trim(),
      content: input.content,
      tags: input.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8),
      readingTimeMinutes: estimateReadingTimeMinutes(input.content),
      status: input.status,
      publishedAt: input.status === 'PUBLISHED' ? (existing.publishedAt ?? now) : null,
      updatedAt: now,
    };
    this.blogs.set(blogId, updated);
    return updated;
  }

  async setBlogStatus(
    blogId: string,
    actorUserId: string,
    status: 'DRAFT' | 'PUBLISHED',
  ): Promise<BlogPostRecord> {
    const existing = this.blogs.get(blogId);
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only change publication status for your own articles.');
    }
    const now = new Date().toISOString();
    const updated: BlogPostRecord = {
      ...existing,
      status,
      publishedAt: status === 'PUBLISHED' ? (existing.publishedAt ?? now) : null,
      updatedAt: now,
    };
    this.blogs.set(blogId, updated);
    return updated;
  }

  async deleteBlog(blogId: string, actorUserId: string): Promise<void> {
    const existing = this.blogs.get(blogId);
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only delete technical articles that you authored.');
    }
    this.blogs.delete(blogId);
  }
}

function extractCookiesAndCsrf(res: request.Response): {
  cookieHeader: string;
  csrfToken: string;
} {
  const rawSetCookie = res.headers['set-cookie'];
  const list = Array.isArray(rawSetCookie) ? rawSetCookie : rawSetCookie ? [rawSetCookie] : [];
  const pairs = list.map((entry) => entry.split(';')[0]);
  const csrfPair = pairs.find((p) => p.startsWith('devconnect_csrf='));
  const csrfToken = csrfPair ? decodeURIComponent(csrfPair.split('=')[1] || '') : '';
  return {
    cookieHeader: pairs.join('; '),
    csrfToken,
  };
}

describe('/api/v1/blogs technical blogging lifecycle, drafts, search & security', () => {
  const originalJwtSecret = process.env['JWT_SECRET'];

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'test-devconnect-blogs-secret-key-min-32-chars!!';
  });

  afterEach(() => {
    process.env['JWT_SECRET'] = originalJwtSecret;
  });

  it('persists drafts privately, publishes cleanly, supports search/tags, enforces author-only authorization, and rejects unsafe URLs', async () => {
    const store = new InMemoryBlogPlatformStore();
    const app = createApiApp({
      authRepo: store,
      portfolioRepo: store,
      blogRepo: store,
      rateLimitMax: 50,
    });

    // Register Author A and Peer B
    const regA = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Elena Vance',
      username: 'elenavance',
      email: 'elena@example.com',
      password: 'StrongPassword#2026',
    });
    expect(regA.status).toBe(201);
    const sessionA = extractCookiesAndCsrf(regA);

    const regB = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Marcus Chen',
      username: 'marcuschen',
      email: 'marcus@example.com',
      password: 'StrongPassword#2026',
    });
    expect(regB.status).toBe(201);
    const sessionB = extractCookiesAndCsrf(regB);

    // 1. Reject unsafe Markdown URLs outside code fences
    const unsafeRes = await request(app)
      .post('/api/v1/blogs')
      .set('Cookie', sessionA.cookieHeader)
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({
        title: 'XSS Attack Vector Study',
        summary: 'Attempted dangerous link injection should be rejected.',
        content: 'Read [this exploit](javascript:alert(1)) for details in production.',
        tags: ['Security'],
        status: 'DRAFT',
      });
    expect(unsafeRes.status).toBe(400);
    expect(unsafeRes.body.code).toBe('UNSAFE_MARKDOWN_URL');

    // 2. Create a valid DRAFT (note: discussion inside fenced ```ts code block is fine)
    const draftRes = await request(app)
      .post('/api/v1/blogs')
      .set('Cookie', sessionA.cookieHeader)
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({
        title: 'PostgreSQL Connection Pooling Under Load',
        summary: 'Sizing pgBouncer transaction pools and avoiding prepared statement clashes.',
        content: [
          '## Connection Pool Sizing',
          '',
          'When scaling **Node.js** API workers against *PostgreSQL*, transaction pooling keeps idle backends low.',
          '',
          '```typescript',
          'const poolSize = Math.max(4, cpuCores * 2);',
          '```',
          '',
          'Reference: [PostgreSQL Docs](https://www.postgresql.org/docs/)',
        ].join('\n'),
        tags: ['PostgreSQL', 'Node.js', 'Architecture'],
        status: 'DRAFT',
      });
    expect(draftRes.status).toBe(201);
    const draft = draftRes.body.blog as BlogPostRecord;
    expect(draft.status).toBe('DRAFT');
    expect(draft.publishedAt).toBeNull();
    expect(draft.slug).toBe('postgresql-connection-pooling-under-load');

    // 3. Drafts NEVER appear in public listings
    const publicFeedWhileDraft = await request(app).get('/api/v1/blogs');
    expect(publicFeedWhileDraft.status).toBe(200);
    expect(publicFeedWhileDraft.body.blogs).toHaveLength(0);

    // Author CAN retrieve their own draft via ?mine=true
    const ownDrafts = await request(app)
      .get('/api/v1/blogs?mine=true')
      .set('Cookie', sessionA.cookieHeader);
    expect(ownDrafts.status).toBe(200);
    expect(ownDrafts.body.blogs).toHaveLength(1);

    // Non-author (Peer B) and unauthenticated user get 403 reading a draft
    const anonDraftRead = await request(app).get(`/api/v1/blogs/${draft.slug}`);
    expect(anonDraftRead.status).toBe(403);

    const peerDraftRead = await request(app)
      .get(`/api/v1/blogs/${draft.id}`)
      .set('Cookie', sessionB.cookieHeader);
    expect(peerDraftRead.status).toBe(403);

    // Non-author cannot edit, publish, or delete Author A's article
    const peerEdit = await request(app)
      .put(`/api/v1/blogs/${draft.id}`)
      .set('Cookie', sessionB.cookieHeader)
      .set('X-CSRF-Token', sessionB.csrfToken)
      .send({
        title: 'Hijacked Title',
        summary: 'Unauthorized edit attempt on peer draft.',
        content: 'Unauthorized content modification attempt.',
        tags: ['Security'],
        status: 'PUBLISHED',
      });
    expect(peerEdit.status).toBe(403);

    const peerPublish = await request(app)
      .patch(`/api/v1/blogs/${draft.id}/publish`)
      .set('Cookie', sessionB.cookieHeader)
      .set('X-CSRF-Token', sessionB.csrfToken)
      .send({ status: 'PUBLISHED' });
    expect(peerPublish.status).toBe(403);

    const peerDelete = await request(app)
      .delete(`/api/v1/blogs/${draft.id}`)
      .set('Cookie', sessionB.cookieHeader)
      .set('X-CSRF-Token', sessionB.csrfToken);
    expect(peerDelete.status).toBe(403);

    // 4. Author A edits draft and publishes it
    const updateRes = await request(app)
      .put(`/api/v1/blogs/${draft.id}`)
      .set('Cookie', sessionA.cookieHeader)
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({
        title: 'PostgreSQL Connection Pooling Under Load',
        summary: 'Updated guide to sizing pgBouncer transaction pools cleanly.',
        content: `${draft.content}\n\n- Keep statement timeouts explicit.`,
        tags: ['PostgreSQL', 'Performance'],
        status: 'DRAFT',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.blog.tags).toEqual(['PostgreSQL', 'Performance']);

    const publishRes = await request(app)
      .patch(`/api/v1/blogs/${draft.id}/publish`)
      .set('Cookie', sessionA.cookieHeader)
      .set('X-CSRF-Token', sessionA.csrfToken)
      .send({ status: 'PUBLISHED' });
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.blog.status).toBe('PUBLISHED');
    expect(publishRes.body.blog.publishedAt).toBeTruthy();

    // 5. Public retrieval by slug and author profile projection
    const publicDetail = await request(app).get(`/api/v1/blogs/${draft.slug}`);
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.blog.title).toBe('PostgreSQL Connection Pooling Under Load');

    const profileRes = await request(app).get('/api/v1/profiles/elenavance');
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.profile.publishedArticles).toHaveLength(1);
    expect(profileRes.body.profile.publishedArticles[0].slug).toBe(draft.slug);

    // 6. Search and tag filtering across multiple published posts
    const secondPost = await request(app)
      .post('/api/v1/blogs')
      .set('Cookie', sessionB.cookieHeader)
      .set('X-CSRF-Token', sessionB.csrfToken)
      .send({
        title: 'Zero-Downtime GraphQL Schema Federation',
        summary: 'Coordinating subgraph rollouts with contract tests.',
        content: 'Use **contract verification** before removing deprecated fields from federated subgraphs.',
        tags: ['GraphQL', 'TypeScript'],
        status: 'PUBLISHED',
      });
    expect(secondPost.status).toBe(201);

    const searchByQuery = await request(app).get('/api/v1/blogs?q=pgBouncer');
    expect(searchByQuery.status).toBe(200);
    expect(searchByQuery.body.blogs).toHaveLength(1);
    expect(searchByQuery.body.blogs[0].id).toBe(draft.id);

    const filterByTag = await request(app).get('/api/v1/blogs?tag=GraphQL');
    expect(filterByTag.status).toBe(200);
    expect(filterByTag.body.blogs).toHaveLength(1);
    expect(filterByTag.body.blogs[0].authorUsername).toBe('marcuschen');

    // 7. Author deletes own article
    const delRes = await request(app)
      .delete(`/api/v1/blogs/${draft.id}`)
      .set('Cookie', sessionA.cookieHeader)
      .set('X-CSRF-Token', sessionA.csrfToken);
    expect(delRes.status).toBe(200);

    const afterDelete = await request(app).get(`/api/v1/blogs/${draft.id}`);
    expect(afterDelete.status).toBe(404);
  });
});
