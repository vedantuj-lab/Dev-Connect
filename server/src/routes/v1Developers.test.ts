import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type {
  DeveloperConnectionState,
  DeveloperDirectoryCard,
  DeveloperDirectoryResponse,
  DeveloperRecommendation,
} from '../../../shared/src/types.ts';
import {
  evaluateDeveloperRecommendation,
  slugifySkill,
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
  DeveloperDiscoveryFilter,
  DiscoveryRepository,
} from '../repositories/discoveryRepository.ts';

interface SeededDeveloper {
  user: StoredUserRecord;
  skills: string[];
  featuredProject: DeveloperDirectoryCard['featuredProject'];
}

class InMemoryDiscoveryStore implements AuthRepository, DiscoveryRepository {
  users = new Map<string, StoredUserRecord>();
  developers = new Map<string, SeededDeveloper>();
  connections: Array<{
    id: string;
    requesterId: string;
    recipientId: string;
    status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  }> = [];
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
      createdAt: new Date(Date.now() + this.seq * 1000),
      profile: {
        username,
        displayName: input.displayName.trim(),
        headline: 'Software Engineer',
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
    this.developers.set(id, { user: record, skills: [], featuredProject: null });
    return record;
  }

  seedDeveloper(opts: {
    id: string;
    displayName: string;
    username: string;
    headline: string;
    location: string;
    skills: string[];
    interests: string[];
    visibility?: 'PUBLIC' | 'PRIVATE';
    openToWork?: boolean;
    joinedAt: string;
    featuredProject?: DeveloperDirectoryCard['featuredProject'];
  }) {
    const user: StoredUserRecord = {
      id: opts.id,
      email: `${opts.username}@example.com`,
      passwordHash: null,
      emailVerified: true,
      tokenVersion: 1,
      createdAt: new Date(opts.joinedAt),
      profile: {
        username: opts.username,
        displayName: opts.displayName,
        headline: opts.headline,
        bio: null,
        location: opts.location,
        interests: opts.interests,
        githubHandle: null,
        githubUrl: null,
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: `https://cdn.example.com/${opts.username}.png`,
        avatarPublicId: null,
        openToWork: opts.openToWork ?? true,
        visibility: opts.visibility ?? 'PUBLIC',
      },
      userSkills: [],
      oauthAccounts: [],
    };
    this.users.set(opts.id, user);
    this.developers.set(opts.id, {
      user,
      skills: opts.skills,
      featuredProject: opts.featuredProject ?? null,
    });
  }

  async updateLastLogin(): Promise<void> {}
  async incrementTokenVersion(): Promise<void> {}
  async upsertGitHubAccount(_input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error('Unused');
  }
  async listUserActivities() {
    return [];
  }

  private getConnectionState(
    viewerId: string | undefined,
    targetId: string,
  ): DeveloperConnectionState {
    if (!viewerId) return 'NONE';
    if (viewerId === targetId) return 'SELF';
    const rel = this.connections.find(
      (c) =>
        (c.requesterId === viewerId && c.recipientId === targetId) ||
        (c.requesterId === targetId && c.recipientId === viewerId),
    );
    if (!rel) return 'NONE';
    if (rel.status === 'ACCEPTED') return 'ACCEPTED';
    if (rel.status === 'DECLINED') return 'DECLINED';
    return rel.requesterId === viewerId ? 'PENDING_SENT' : 'PENDING_RECEIVED';
  }

  private toCard(entry: SeededDeveloper, viewerId?: string): DeveloperDirectoryCard {
    const p = entry.user.profile!;
    return {
      userId: entry.user.id,
      username: p.username,
      displayName: p.displayName,
      headline: p.headline,
      location: p.location,
      avatarUrl: p.avatarUrl,
      openToWork: p.openToWork,
      topSkills: entry.skills.slice(0, 5),
      interests: p.interests,
      featuredProject: entry.featuredProject,
      connectionState: this.getConnectionState(viewerId, entry.user.id),
      joinedAt: entry.user.createdAt.toISOString(),
    };
  }

  async searchDevelopers(filter: DeveloperDiscoveryFilter): Promise<DeveloperDirectoryResponse> {
    const publicEntries = Array.from(this.developers.values()).filter(
      (d) => d.user.profile?.visibility === 'PUBLIC',
    );

    const skillSet = new Set<string>();
    const locationSet = new Set<string>();
    const interestSet = new Set<string>();
    for (const d of publicEntries) {
      d.skills.forEach((s) => skillSet.add(s));
      if (d.user.profile?.location) locationSet.add(d.user.profile.location);
      d.user.profile?.interests.forEach((i) => interestSet.add(i));
    }

    const q = filter.q?.trim().toLowerCase() ?? '';
    const skill = filter.skill?.trim().toLowerCase() ?? '';
    const location = filter.location?.trim().toLowerCase() ?? '';
    const interest = filter.interest?.trim().toLowerCase() ?? '';

    const filtered = publicEntries.filter((d) => {
      const p = d.user.profile!;
      if (filter.openToWork && !p.openToWork) return false;
      if (
        skill &&
        !d.skills.some((s) => s.toLowerCase() === skill || slugifySkill(s) === slugifySkill(skill))
      ) {
        return false;
      }
      if (location && !(p.location || '').toLowerCase().includes(location)) return false;
      if (interest && !p.interests.some((i) => i.toLowerCase().includes(interest))) return false;
      if (q) {
        const hit =
          p.displayName.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q) ||
          (p.location || '').toLowerCase().includes(q) ||
          (p.headline || '').toLowerCase().includes(q) ||
          d.skills.some((s) => s.toLowerCase().includes(q)) ||
          p.interests.some((i) => i.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    const sort = filter.sort ?? 'relevance';
    const sorted = [...filtered].sort((a, b) => {
      const pa = a.user.profile!;
      const pb = b.user.profile!;
      if (sort === 'recent') {
        return b.user.createdAt.getTime() - a.user.createdAt.getTime();
      }
      if (sort === 'alphabetical') {
        return pa.displayName.localeCompare(pb.displayName);
      }
      const score = (entry: SeededDeveloper) => {
        const p = entry.user.profile!;
        let s = entry.featuredProject?.featured ? 6 : 0;
        if (q) {
          if (p.displayName.toLowerCase() === q || p.username.toLowerCase() === q) s += 100;
          else if (p.displayName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)) {
            s += 45;
          }
          if (entry.skills.some((sk) => sk.toLowerCase() === q)) s += 55;
          else if (entry.skills.some((sk) => sk.toLowerCase().includes(q))) s += 30;
          if (p.interests.some((i) => i.toLowerCase().includes(q))) s += 20;
          if ((p.location || '').toLowerCase().includes(q)) s += 15;
        }
        return s;
      };
      return score(b) - score(a) || pa.displayName.localeCompare(pb.displayName);
    });

    const totalItems = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / filter.limit));
    const safePage = Math.min(filter.page, totalPages);
    const skip = (safePage - 1) * filter.limit;
    const pageSlice = sorted.slice(skip, skip + filter.limit);

    return {
      developers: pageSlice.map((e) => this.toCard(e, filter.viewerUserId)),
      pagination: {
        page: safePage,
        limit: filter.limit,
        totalItems,
        totalPages,
        hasNextPage: safePage < totalPages && totalItems > 0,
        hasPreviousPage: safePage > 1,
      },
      facets: {
        skills: Array.from(skillSet).sort(),
        locations: Array.from(locationSet).sort(),
        interests: Array.from(interestSet).sort(),
      },
      sort,
    };
  }

  async getRecommendations(
    viewerUserId: string,
    limit = 6,
  ): Promise<DeveloperRecommendation[]> {
    const viewer = this.developers.get(viewerUserId);
    if (!viewer) return [];

    const excluded = new Set<string>([viewerUserId]);
    const viewerAcceptedPeers = new Set<string>();
    for (const c of this.connections) {
      if (c.requesterId === viewerUserId || c.recipientId === viewerUserId) {
        const peer = c.requesterId === viewerUserId ? c.recipientId : c.requesterId;
        excluded.add(peer);
        if (c.status === 'ACCEPTED') viewerAcceptedPeers.add(peer);
      }
    }

    const recs: DeveloperRecommendation[] = [];
    for (const entry of this.developers.values()) {
      if (entry.user.profile?.visibility !== 'PUBLIC') continue;
      if (excluded.has(entry.user.id)) continue;

      const candidateAcceptedPeers = this.connections
        .filter(
          (c) =>
            c.status === 'ACCEPTED' &&
            (c.requesterId === entry.user.id || c.recipientId === entry.user.id),
        )
        .map((c) => {
          const peerId = c.requesterId === entry.user.id ? c.recipientId : c.requesterId;
          return {
            userId: peerId,
            displayName: this.developers.get(peerId)?.user.profile?.displayName ?? 'Peer',
          };
        });

      const evalRes = evaluateDeveloperRecommendation({
        viewerSkills: viewer.skills,
        viewerInterests: viewer.user.profile?.interests ?? [],
        viewerAcceptedPeerIds: viewerAcceptedPeers,
        candidateSkills: entry.skills,
        candidateInterests: entry.user.profile?.interests ?? [],
        candidateAcceptedPeers,
      });

      if (evalRes.score > 0 && evalRes.reasons.length > 0) {
        recs.push({
          developer: this.toCard(entry, viewerUserId),
          score: evalRes.score,
          reasons: evalRes.reasons,
          summary: evalRes.summary,
        });
      }
    }

    return recs.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<{ connectionId: string; status: DeveloperConnectionState }> {
    if (requesterId === recipientId) throw new ConflictError('Cannot connect to self');
    const target = this.developers.get(recipientId);
    if (!target) throw new NotFoundError('Developer not found');
    if (target.user.profile?.visibility === 'PRIVATE') {
      throw new ForbiddenError('Private profile');
    }
    const existing = this.connections.find(
      (c) =>
        (c.requesterId === requesterId && c.recipientId === recipientId) ||
        (c.requesterId === recipientId && c.recipientId === requesterId),
    );
    if (existing) throw new ConflictError('Connection already exists');

    const id = `conn_${this.seq++}`;
    this.connections.push({
      id,
      requesterId,
      recipientId,
      status: 'PENDING',
    });
    return { connectionId: id, status: 'PENDING_SENT' };
  }
}

function extractCookiesAndCsrf(res: request.Response) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const pairs = list.map((entry) => entry.split(';')[0]);
  const csrfPair = pairs.find((p) => p.startsWith('devconnect_csrf='));
  return {
    cookieHeader: pairs.join('; '),
    csrfToken: csrfPair ? decodeURIComponent(csrfPair.split('=')[1] || '') : '',
  };
}

describe('/api/v1/developers search, filters, pagination, authorization & recommendations', () => {
  const originalJwtSecret = process.env['JWT_SECRET'];

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'test-devconnect-discovery-secret-min-32-chars!!';
  });

  afterEach(() => {
    process.env['JWT_SECRET'] = originalJwtSecret;
  });

  it('supports multi-field search, combined filters, sorting, pagination metadata, empty states, auth checks, and explainable recommendation exclusions', async () => {
    const store = new InMemoryDiscoveryStore();
    const app = createApiApp({
      authRepo: store,
      discoveryRepo: store,
      rateLimitMax: 50,
    });

    // Register viewer (user_1) via real auth flow
    const reg = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Aarav Mehta',
      username: 'aaravmehta',
      email: 'aarav@example.com',
      password: 'StrongPassword#2026',
    });
    expect(reg.status).toBe(201);
    const viewerSession = extractCookiesAndCsrf(reg);
    const viewerEntry = store.developers.get(reg.body.user.id)!;
    viewerEntry.skills = ['React', 'TypeScript'];
    viewerEntry.user.profile!.location = 'Bengaluru, India';
    viewerEntry.user.profile!.interests = ['Distributed Systems', 'Developer Tools'];

    // Seed diverse developer directory (5 more public + 1 private)
    store.seedDeveloper({
      id: 'dev_elena',
      displayName: 'Elena Vance',
      username: 'elenavance',
      headline: 'Staff Backend & PostgreSQL Architect',
      location: 'Berlin, Germany',
      skills: ['PostgreSQL', 'Node.js', 'TypeScript'],
      interests: ['Distributed Systems', 'Compilers'],
      joinedAt: '2026-10-01T10:00:00.000Z',
      featuredProject: {
        id: 'proj_pg',
        title: 'PgPool Router',
        slug: 'pgpool-router',
        summary: 'Adaptive transaction pooler for multi-tenant clusters.',
        techStack: ['PostgreSQL', 'Go'],
        featured: true,
      },
    });

    store.seedDeveloper({
      id: 'dev_marcus',
      displayName: 'Marcus Chen',
      username: 'marcuschen',
      headline: 'Principal Frontend Engineer',
      location: 'San Francisco, USA',
      skills: ['React', 'GraphQL', 'TypeScript'],
      interests: ['Accessibility', 'Design Systems'],
      joinedAt: '2026-11-15T10:00:00.000Z',
      featuredProject: {
        id: 'proj_a11y',
        title: 'FocusGrid UI',
        slug: 'focusgrid-ui',
        summary: 'Accessible virtualized engineering tables.',
        techStack: ['React', 'TypeScript'],
        featured: true,
      },
    });

    store.seedDeveloper({
      id: 'dev_priya',
      displayName: 'Priya Nair',
      username: 'priyanair',
      headline: 'Systems & Rust Infrastructure Engineer',
      location: 'Bengaluru, India',
      skills: ['Rust', 'Kubernetes', 'Go'],
      interests: ['WebAssembly', 'Observability'],
      joinedAt: '2026-12-10T10:00:00.000Z',
    });

    store.seedDeveloper({
      id: 'dev_declined',
      displayName: 'Lucas Meyer',
      username: 'lucasmeyer',
      headline: 'Platform Engineer',
      location: 'Berlin, Germany',
      skills: ['TypeScript', 'PostgreSQL'],
      interests: ['Distributed Systems'],
      joinedAt: '2026-09-01T10:00:00.000Z',
    });

    store.seedDeveloper({
      id: 'dev_private',
      displayName: 'Hidden Engineer',
      username: 'hiddeneng',
      headline: 'Stealth Cryptography',
      location: 'Zurich, Switzerland',
      skills: ['Rust', 'TypeScript'],
      interests: ['Distributed Systems'],
      visibility: 'PRIVATE',
      joinedAt: '2026-12-20T10:00:00.000Z',
    });

    // Connection fixtures for exclusions & mutual connections:
    // - viewer <-> marcus is ACCEPTED (so marcus excluded from recommendations, but acts as mutual connection!)
    // - elena <-> marcus is ACCEPTED (gives elena a mutual connection with viewer!)
    // - viewer <-> lucas is DECLINED (must exclude lucas from recommendations!)
    store.connections.push(
      { id: 'c1', requesterId: reg.body.user.id, recipientId: 'dev_marcus', status: 'ACCEPTED' },
      { id: 'c2', requesterId: 'dev_elena', recipientId: 'dev_marcus', status: 'ACCEPTED' },
      { id: 'c3', requesterId: 'dev_declined', recipientId: reg.body.user.id, status: 'DECLINED' },
    );

    // 1. Search by name, username, skill, location, and technical interest + private exclusion
    const byName = await request(app).get('/api/v1/developers?q=Priya');
    expect(byName.status).toBe(200);
    expect(byName.body.developers.map((d: DeveloperDirectoryCard) => d.username)).toEqual(['priyanair']);

    const byUsername = await request(app).get('/api/v1/developers?q=marcuschen');
    expect(byUsername.status).toBe(200);
    expect(byUsername.body.developers[0].displayName).toBe('Marcus Chen');

    const bySkill = await request(app).get('/api/v1/developers?q=Rust');
    expect(bySkill.status).toBe(200);
    // Only priyanair is PUBLIC; hiddeneng is PRIVATE and must not appear!
    expect(bySkill.body.developers.map((d: DeveloperDirectoryCard) => d.username)).toEqual(['priyanair']);

    const byLocation = await request(app).get('/api/v1/developers?q=Bengaluru');
    expect(byLocation.status).toBe(200);
    expect(byLocation.body.developers).toHaveLength(2);

    const byInterest = await request(app).get('/api/v1/developers?q=Compilers');
    expect(byInterest.status).toBe(200);
    expect(byInterest.body.developers.map((d: DeveloperDirectoryCard) => d.username)).toEqual(['elenavance']);

    // 2. Combined filters (skill + location + interest)
    const combined = await request(app).get(
      '/api/v1/developers?skill=TypeScript&location=Berlin&interest=Compilers',
    );
    expect(combined.status).toBe(200);
    expect(combined.body.developers).toHaveLength(1);
    expect(combined.body.developers[0].username).toBe('elenavance');
    expect(combined.body.developers[0].featuredProject?.title).toBe('PgPool Router');

    // 3. Sorting: alphabetical & recent
    const alpha = await request(app).get('/api/v1/developers?sort=alphabetical&limit=10');
    expect(alpha.status).toBe(200);
    const alphaNames = alpha.body.developers.map((d: DeveloperDirectoryCard) => d.displayName);
    expect(alphaNames).toEqual([...alphaNames].sort((a, b) => a.localeCompare(b)));

    const recent = await request(app).get('/api/v1/developers?sort=recent&limit=10');
    expect(recent.status).toBe(200);
    expect(recent.body.developers[0].username).toBe('aaravmehta'); // registered most recently

    // 4. Pagination & metadata (5 public profiles total, limit=2 -> 3 pages)
    const page1 = await request(app)
      .get('/api/v1/developers?sort=alphabetical&page=1&limit=2')
      .set('Cookie', viewerSession.cookieHeader);
    expect(page1.status).toBe(200);
    expect(page1.body.developers).toHaveLength(2);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 5,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
    });
    // Also verify connectionState hydration on directory card
    const page3 = await request(app)
      .get('/api/v1/developers?sort=alphabetical&page=3&limit=2')
      .set('Cookie', viewerSession.cookieHeader);
    expect(page3.status).toBe(200);
    expect(page3.body.developers).toHaveLength(1);
    expect(page3.body.pagination.hasNextPage).toBe(false);
    expect(page3.body.pagination.hasPreviousPage).toBe(true);

    // 5. Empty results & validation
    const emptyRes = await request(app).get('/api/v1/developers?q=Haskell&location=Antarctica');
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.developers).toHaveLength(0);
    expect(emptyRes.body.pagination.totalItems).toBe(0);

    const invalidLimit = await request(app).get('/api/v1/developers?limit=500');
    expect(invalidLimit.status).toBe(400);

    // 6. Authorization checks
    const unauthRecs = await request(app).get('/api/v1/developers/recommendations');
    expect(unauthRecs.status).toBe(401);

    const unauthConnect = await request(app)
      .post('/api/v1/connections/request')
      .send({ recipientId: 'dev_elena' });
    expect(unauthConnect.status).toBe(401);

    // 7. Explainable Recommendations & Exclusions
    const recsRes = await request(app)
      .get('/api/v1/developers/recommendations')
      .set('Cookie', viewerSession.cookieHeader);
    expect(recsRes.status).toBe(200);

    const recUsernames = recsRes.body.recommendations.map(
      (r: DeveloperRecommendation) => r.developer.username,
    );
    // Excludes self (aaravmehta), private (hiddeneng), accepted (marcuschen), and declined (lucasmeyer)
    expect(recUsernames).not.toContain('aaravmehta');
    expect(recUsernames).not.toContain('hiddeneng');
    expect(recUsernames).not.toContain('marcuschen');
    expect(recUsernames).not.toContain('lucasmeyer');
    expect(recUsernames).toEqual(['elenavance']);

    const elenaRec = recsRes.body.recommendations[0] as DeveloperRecommendation;
    const reasonTypes = elenaRec.reasons.map((r) => r.type);
    expect(reasonTypes).toContain('shared_skill');
    expect(reasonTypes).toContain('complementary_skill');
    expect(reasonTypes).toContain('shared_interest');
    expect(reasonTypes).toContain('mutual_connection');
    expect(elenaRec.summary).toContain('PostgreSQL');
    expect(elenaRec.summary).toContain('Marcus Chen');

    // 8. Sending a connection request updates card connectionState and excludes from future recommendations
    const connectRes = await request(app)
      .post('/api/v1/connections/request')
      .set('Cookie', viewerSession.cookieHeader)
      .set('X-CSRF-Token', viewerSession.csrfToken)
      .send({ recipientId: 'dev_elena' });
    expect(connectRes.status).toBe(201);
    expect(connectRes.body.status).toBe('PENDING_SENT');

    const elenaCheck = await request(app)
      .get('/api/v1/developers?q=elenavance')
      .set('Cookie', viewerSession.cookieHeader);
    expect(elenaCheck.body.developers[0].connectionState).toBe('PENDING_SENT');

    const recsAfterConnect = await request(app)
      .get('/api/v1/developers/recommendations')
      .set('Cookie', viewerSession.cookieHeader);
    expect(recsAfterConnect.body.recommendations).toHaveLength(0);
  });
});
