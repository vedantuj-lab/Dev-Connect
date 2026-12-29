import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type {
  ConnectionsOverviewResponse,
  EndorsementMutationResult,
  FullDeveloperProfile,
  NetworkingConnectionItem,
  PortfolioProjectRecord,
  ProfileConnectionSummary,
  ProfileEndorsementSummary,
  UserSkillSummary,
} from '../../../shared/src/types.ts';
import { calculateProfileCompletion, slugifySkill } from '../../../shared/src/validation.ts';
import { createApiApp } from '../app.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';
import {
  BadRequestError,
  type NetworkRepository,
} from '../repositories/networkRepository.ts';
import type {
  PortfolioRepository,
  ProfileUpdateInput,
  ProjectListFilter,
  ProjectUpsertInput,
} from '../repositories/portfolioRepository.ts';

interface InMemoryConnection {
  id: string;
  requesterId: string;
  recipientId: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  createdAt: Date;
  updatedAt: Date;
}

interface InMemoryEndorsement {
  id: string;
  endorserId: string;
  recipientId: string;
  skillId: string;
  note: string | null;
  createdAt: Date;
}

class InMemoryNetworkingStore
  implements AuthRepository, PortfolioRepository, NetworkRepository
{
  users = new Map<string, StoredUserRecord>();
  skillsCatalog = new Map<string, { id: string; name: string; slug: string; category: string | null }>();
  connections: InMemoryConnection[] = [];
  endorsements: InMemoryEndorsement[] = [];
  private seq = 1;

  isReady(): boolean {
    return true;
  }

  // --- AuthRepository ---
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
        headline: 'Full-Stack Engineer',
        bio: null,
        location: 'Remote',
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

  // --- PortfolioRepository ---
  private findUserByIdentifier(identifier: string): StoredUserRecord | null {
    const byId = this.users.get(identifier);
    if (byId) return byId;
    const lowered = identifier.toLowerCase();
    for (const u of this.users.values()) {
      if (u.profile?.username === lowered) return u;
    }
    return null;
  }

  async getFullProfile(
    identifier: string,
    viewerUserId?: string,
  ): Promise<FullDeveloperProfile | null> {
    const user = this.findUserByIdentifier(identifier);
    if (!user || !user.profile) return null;
    if (user.profile.visibility === 'PRIVATE' && user.id !== viewerUserId) return null;

    const acceptedConns = this.connections.filter(
      (c) => c.status === 'ACCEPTED' && (c.requesterId === user.id || c.recipientId === user.id),
    );
    const connectionSummaries: ProfileConnectionSummary[] = acceptedConns
      .map((c) => {
        const peerId = c.requesterId === user.id ? c.recipientId : c.requesterId;
        const peer = this.users.get(peerId);
        if (!peer?.profile) return null;
        return {
          id: c.id,
          userId: peer.id,
          username: peer.profile.username,
          displayName: peer.profile.displayName,
          headline: peer.profile.headline,
          avatarUrl: peer.profile.avatarUrl,
        };
      })
      .filter((x): x is ProfileConnectionSummary => x !== null);

    let connectionState: FullDeveloperProfile['connectionState'] = 'NONE';
    let connectionId: string | null = null;
    let mutualConnections: ProfileConnectionSummary[] = [];

    if (viewerUserId) {
      if (viewerUserId === user.id) {
        connectionState = 'SELF';
      } else {
        const rel = this.connections.find(
          (c) =>
            (c.requesterId === viewerUserId && c.recipientId === user.id) ||
            (c.requesterId === user.id && c.recipientId === viewerUserId),
        );
        if (rel) {
          connectionId = rel.id;
          if (rel.status === 'ACCEPTED') connectionState = 'ACCEPTED';
          else if (rel.status === 'DECLINED') connectionState = 'DECLINED';
          else connectionState = rel.requesterId === viewerUserId ? 'PENDING_SENT' : 'PENDING_RECEIVED';
        }
        mutualConnections = await this.getMutualConnections(viewerUserId, user.id);
      }
    }

    const endorsements: ProfileEndorsementSummary[] = this.endorsements
      .filter((e) => e.recipientId === user.id)
      .map((e) => {
        const endorser = this.users.get(e.endorserId);
        const skill = this.skillsCatalog.get(e.skillId);
        return {
          id: e.id,
          endorserId: e.endorserId,
          endorserUsername: endorser?.profile?.username ?? 'developer',
          endorserDisplayName: endorser?.profile?.displayName ?? 'Developer',
          skillId: e.skillId,
          skillName: skill?.name ?? 'Skill',
          note: e.note,
          createdAt: e.createdAt.toISOString(),
        };
      });

    const skills: UserSkillSummary[] = (user.userSkills ?? []).map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      proficiency: us.proficiency,
      endorsementCount: us.endorsementCount,
    }));

    return {
      id: user.id,
      userId: user.id,
      username: user.profile.username,
      displayName: user.profile.displayName,
      headline: user.profile.headline,
      bio: user.profile.bio,
      location: user.profile.location,
      interests: user.profile.interests,
      githubHandle: user.profile.githubHandle,
      githubUrl: user.profile.githubUrl,
      linkedinUrl: user.profile.linkedinUrl,
      websiteUrl: user.profile.websiteUrl,
      avatarUrl: user.profile.avatarUrl,
      avatarPublicId: user.profile.avatarPublicId,
      openToWork: user.profile.openToWork,
      visibility: user.profile.visibility,
      skills,
      featuredProjects: [],
      projects: [],
      publishedArticles: [],
      connections: connectionSummaries,
      endorsements,
      connectionState,
      connectionId,
      mutualConnections,
      profileCompletion: calculateProfileCompletion({
        headline: user.profile.headline,
        bio: user.profile.bio,
        location: user.profile.location,
        avatarUrl: user.profile.avatarUrl,
        githubUrl: user.profile.githubUrl,
        linkedinUrl: user.profile.linkedinUrl,
        websiteUrl: user.profile.websiteUrl,
        skillsCount: skills.length,
        interestsCount: user.profile.interests.length,
      }),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.createdAt.toISOString(),
    };
  }

  async addUserSkill(
    userId: string,
    input: { name: string; category?: string; proficiency?: number },
  ): Promise<UserSkillSummary[]> {
    const user = this.users.get(userId);
    if (!user) throw new NotFoundError('User not found');
    const slug = slugifySkill(input.name);
    let catalog = Array.from(this.skillsCatalog.values()).find((s) => s.slug === slug);
    if (!catalog) {
      catalog = {
        id: `skill_${this.seq++}`,
        name: input.name.trim(),
        slug,
        category: input.category ?? 'Engineering',
      };
      this.skillsCatalog.set(catalog.id, catalog);
    }

    const list = user.userSkills ?? [];
    if (!list.some((us) => us.skillId === catalog!.id)) {
      list.push({
        id: `uskill_${this.seq++}`,
        skillId: catalog.id,
        proficiency: input.proficiency ?? 4,
        endorsementCount: 0,
        skill: {
          name: catalog.name,
          slug: catalog.slug,
          category: catalog.category,
        },
      });
      user.userSkills = list;
    }

    return list.map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      proficiency: us.proficiency,
      endorsementCount: us.endorsementCount,
    }));
  }

  async updateOwnProfile(_userId: string, _input: ProfileUpdateInput): Promise<FullDeveloperProfile> {
    throw new Error('Unused');
  }
  async updateOwnAvatar(): Promise<FullDeveloperProfile> {
    throw new Error('Unused');
  }
  async removeUserSkill(): Promise<UserSkillSummary[]> {
    throw new Error('Unused');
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
  async importGitHubRepository(): Promise<PortfolioProjectRecord> {
    throw new Error('Unused');
  }
  async getUserGitHubContext(): Promise<{ accessToken: string | null; githubHandle: string | null }> {
    return { accessToken: null, githubHandle: null };
  }

  // --- NetworkRepository ---
  async getMutualConnections(
    viewerUserId: string,
    targetUserId: string,
  ): Promise<ProfileConnectionSummary[]> {
    if (viewerUserId === targetUserId) return [];
    const acceptedPeersFor = (uid: string) => {
      const map = new Map<string, string>();
      for (const c of this.connections) {
        if (c.status !== 'ACCEPTED') continue;
        if (c.requesterId === uid) map.set(c.recipientId, c.id);
        else if (c.recipientId === uid) map.set(c.requesterId, c.id);
      }
      return map;
    };

    const viewerPeers = acceptedPeersFor(viewerUserId);
    const targetPeers = acceptedPeersFor(targetUserId);

    const mutuals: ProfileConnectionSummary[] = [];
    for (const [peerId, connId] of viewerPeers.entries()) {
      if (peerId === targetUserId || !targetPeers.has(peerId)) continue;
      const peer = this.users.get(peerId);
      if (!peer?.profile) continue;
      mutuals.push({
        id: connId,
        userId: peer.id,
        username: peer.profile.username,
        displayName: peer.profile.displayName,
        headline: peer.profile.headline,
        avatarUrl: peer.profile.avatarUrl,
      });
    }
    return mutuals;
  }

  private async toNetworkingItem(
    c: InMemoryConnection,
    viewerUserId: string,
  ): Promise<NetworkingConnectionItem> {
    const isOutgoing = c.requesterId === viewerUserId;
    const peerId = isOutgoing ? c.recipientId : c.requesterId;
    const peer = this.users.get(peerId);
    const mutualConnections = await this.getMutualConnections(viewerUserId, peerId);

    return {
      id: c.id,
      requesterId: c.requesterId,
      recipientId: c.recipientId,
      status: c.status,
      direction: isOutgoing ? 'OUTGOING' : 'INCOMING',
      peer: {
        userId: peerId,
        username: peer?.profile?.username ?? 'developer',
        displayName: peer?.profile?.displayName ?? 'Developer',
        headline: peer?.profile?.headline ?? null,
        location: peer?.profile?.location ?? null,
        avatarUrl: peer?.profile?.avatarUrl ?? null,
        topSkills: (peer?.userSkills ?? []).map((us) => us.skill.name),
      },
      mutualConnections,
      mutualCount: mutualConnections.length,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  async listConnections(viewerUserId: string): Promise<ConnectionsOverviewResponse> {
    const accepted: NetworkingConnectionItem[] = [];
    const incoming: NetworkingConnectionItem[] = [];
    const sent: NetworkingConnectionItem[] = [];

    for (const c of this.connections) {
      if (c.requesterId !== viewerUserId && c.recipientId !== viewerUserId) continue;
      if (c.status === 'DECLINED') continue;
      const item = await this.toNetworkingItem(c, viewerUserId);
      if (c.status === 'ACCEPTED') accepted.push(item);
      else if (c.recipientId === viewerUserId) incoming.push(item);
      else sent.push(item);
    }

    return { accepted, incoming, sent };
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<NetworkingConnectionItem> {
    if (requesterId === recipientId) {
      throw new BadRequestError('Users cannot connect with themselves.');
    }
    const target = this.users.get(recipientId);
    if (!target?.profile) throw new NotFoundError('Developer profile not found.');
    if (target.profile.visibility === 'PRIVATE') {
      throw new ForbiddenError('Cannot send a connection request to a private profile.');
    }

    const existing = this.connections.find(
      (c) =>
        (c.requesterId === requesterId && c.recipientId === recipientId) ||
        (c.requesterId === recipientId && c.recipientId === requesterId),
    );
    if (existing) {
      if (existing.status === 'ACCEPTED') {
        throw new ConflictError('You are already connected with this developer.');
      }
      if (existing.status === 'PENDING') {
        throw new ConflictError(
          existing.requesterId === requesterId
            ? 'A connection request is already pending.'
            : 'This developer has already sent you a pending request.',
        );
      }
      throw new ConflictError(
        'A previous declined request exists for this pair. Remove it before requesting again.',
      );
    }

    const now = new Date();
    const created: InMemoryConnection = {
      id: `conn_${this.seq++}`,
      requesterId,
      recipientId,
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    this.connections.push(created);
    return this.toNetworkingItem(created, requesterId);
  }

  async acceptConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<NetworkingConnectionItem> {
    const conn = this.connections.find((c) => c.id === connectionId);
    if (!conn) throw new NotFoundError('Connection request not found.');
    if (conn.recipientId !== actorUserId) {
      throw new ForbiddenError('Only the recipient can accept a connection request.');
    }
    if (conn.status !== 'PENDING') {
      throw new ConflictError('Only pending connection requests can be accepted.');
    }
    conn.status = 'ACCEPTED';
    conn.updatedAt = new Date();
    return this.toNetworkingItem(conn, actorUserId);
  }

  async rejectConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<{ id: string; status: 'DECLINED' }> {
    const conn = this.connections.find((c) => c.id === connectionId);
    if (!conn) throw new NotFoundError('Connection request not found.');
    if (conn.recipientId !== actorUserId) {
      throw new ForbiddenError('Only the recipient can reject a connection request.');
    }
    if (conn.status !== 'PENDING') {
      throw new ConflictError('Only pending connection requests can be rejected.');
    }
    conn.status = 'DECLINED';
    conn.updatedAt = new Date();
    return { id: conn.id, status: 'DECLINED' };
  }

  async removeConnection(connectionId: string, actorUserId: string): Promise<void> {
    const idx = this.connections.findIndex((c) => c.id === connectionId);
    if (idx === -1) throw new NotFoundError('Connection not found.');
    const conn = this.connections[idx];
    if (conn.requesterId !== actorUserId && conn.recipientId !== actorUserId) {
      throw new ForbiddenError('Only connection participants can remove this relationship.');
    }
    this.connections.splice(idx, 1);
  }

  async createEndorsement(
    endorserId: string,
    input: { recipientId: string; skillId: string; note?: string },
  ): Promise<EndorsementMutationResult> {
    if (endorserId === input.recipientId) {
      throw new ForbiddenError('Developers cannot endorse their own skills.');
    }
    const accepted = this.connections.find(
      (c) =>
        c.status === 'ACCEPTED' &&
        ((c.requesterId === endorserId && c.recipientId === input.recipientId) ||
          (c.requesterId === input.recipientId && c.recipientId === endorserId)),
    );
    if (!accepted) {
      throw new ForbiddenError(
        'You must have an accepted connection before endorsing this developer.',
      );
    }

    const recipient = this.users.get(input.recipientId);
    const userSkill = (recipient?.userSkills ?? []).find(
      (us) => us.skillId === input.skillId || us.id === input.skillId,
    );
    if (!userSkill) {
      throw new NotFoundError('Skill does not exist on this developer profile.');
    }

    const dup = this.endorsements.find(
      (e) =>
        e.endorserId === endorserId &&
        e.recipientId === input.recipientId &&
        e.skillId === userSkill.skillId,
    );
    if (dup) {
      throw new ConflictError(
        `You have already endorsed ${userSkill.skill.name} for this developer.`,
      );
    }

    const endorser = this.users.get(endorserId);
    const created: InMemoryEndorsement = {
      id: `end_${this.seq++}`,
      endorserId,
      recipientId: input.recipientId,
      skillId: userSkill.skillId,
      note: input.note?.trim() || null,
      createdAt: new Date(),
    };
    this.endorsements.push(created);
    userSkill.endorsementCount += 1;

    return {
      endorsement: {
        id: created.id,
        endorserId,
        endorserUsername: endorser?.profile?.username ?? 'developer',
        endorserDisplayName: endorser?.profile?.displayName ?? 'Developer',
        skillId: userSkill.skillId,
        skillName: userSkill.skill.name,
        note: created.note,
        createdAt: created.createdAt.toISOString(),
      },
      endorsementCount: userSkill.endorsementCount,
    };
  }

  async removeEndorsement(
    endorsementId: string,
    actorUserId: string,
  ): Promise<{ id: string; recipientId: string; skillId: string; endorsementCount: number }> {
    const idx = this.endorsements.findIndex((e) => e.id === endorsementId);
    if (idx === -1) throw new NotFoundError('Endorsement not found.');
    const existing = this.endorsements[idx];
    if (existing.endorserId !== actorUserId) {
      throw new ForbiddenError('Only the endorser can remove this endorsement.');
    }
    this.endorsements.splice(idx, 1);

    const recipient = this.users.get(existing.recipientId);
    const userSkill = (recipient?.userSkills ?? []).find(
      (us) => us.skillId === existing.skillId,
    );
    if (userSkill && userSkill.endorsementCount > 0) {
      userSkill.endorsementCount -= 1;
    }

    return {
      id: existing.id,
      recipientId: existing.recipientId,
      skillId: existing.skillId,
      endorsementCount: userSkill?.endorsementCount ?? 0,
    };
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

async function registerAccount(
  app: ReturnType<typeof createApiApp>,
  input: { displayName: string; username: string; email: string },
) {
  const res = await request(app).post('/api/v1/auth/register').send({
    ...input,
    password: 'StrongPassword#2026',
  });
  expect(res.status).toBe(201);
  return {
    user: res.body.user as { id: string; username: string; displayName: string },
    ...extractCookiesAndCsrf(res),
  };
}

describe('/api/v1/connections & /api/v1/endorsements multi-account integrity', () => {
  const originalJwtSecret = process.env['JWT_SECRET'];

  beforeEach(() => {
    process.env['JWT_SECRET'] = 'test-devconnect-networking-secret-min-32-chars!!';
  });

  afterEach(() => {
    process.env['JWT_SECRET'] = originalJwtSecret;
  });

  it('enforces all connection rules, mutual connections, authorization, and skill endorsement invariants across 3 isolated accounts', async () => {
    const store = new InMemoryNetworkingStore();
    const app = createApiApp({
      authRepo: store,
      portfolioRepo: store,
      networkRepo: store,
      rateLimitMax: 100,
    });

    // Register 3 isolated accounts
    const alice = await registerAccount(app, {
      displayName: 'Alice Rivera',
      username: 'alicerivera',
      email: 'alice@example.com',
    });
    const bob = await registerAccount(app, {
      displayName: 'Bob Patel',
      username: 'bobpatel',
      email: 'bob@example.com',
    });
    const charlie = await registerAccount(app, {
      displayName: 'Charlie Kim',
      username: 'charliekim',
      email: 'charlie@example.com',
    });

    // Add a skill to Bob so endorsements can target a persisted Skill / UserSkill
    const bobSkillRes = await request(app)
      .post('/api/v1/profiles/me/skills')
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ name: 'TypeScript', category: 'Languages', proficiency: 5 });
    expect(bobSkillRes.status).toBe(201);
    const bobTypeScriptSkillId = bobSkillRes.body.skills[0].skillId as string;

    // Rule: Unauthenticated access blocked
    const unauthList = await request(app).get('/api/v1/connections');
    expect(unauthList.status).toBe(401);

    // Rule 1: Self-connection prohibited
    const selfConn = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: alice.user.id });
    expect(selfConn.status).toBe(400);

    // Missing CSRF token blocked
    const noCsrf = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .send({ recipientId: bob.user.id });
    expect(noCsrf.status).toBe(403);

    // Alice sends connection request to Bob
    const sendRes = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.status).toBe('PENDING_SENT');
    const aliceBobConnId = sendRes.body.connection.id as string;

    // Rule 2: Duplicate active request prohibited
    const dupRes = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id });
    expect(dupRes.status).toBe(409);

    // Rule 3: Reversed connection pair prohibited (Bob -> Alice while Alice -> Bob pending)
    const reversedPending = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ recipientId: alice.user.id });
    expect(reversedPending.status).toBe(409);

    // Verify Alice sees it in sent, Bob sees it in incoming
    const aliceList1 = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', alice.cookieHeader);
    expect(aliceList1.status).toBe(200);
    expect(aliceList1.body.sent).toHaveLength(1);
    expect(aliceList1.body.incoming).toHaveLength(0);

    const bobList1 = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', bob.cookieHeader);
    expect(bobList1.status).toBe(200);
    expect(bobList1.body.incoming).toHaveLength(1);
    expect(bobList1.body.incoming[0].peer.username).toBe('alicerivera');

    // Rule 4: Only recipient can accept or reject
    const requesterAccept = await request(app)
      .patch(`/api/v1/connections/${aliceBobConnId}/accept`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(requesterAccept.status).toBe(403);

    const thirdPartyReject = await request(app)
      .patch(`/api/v1/connections/${aliceBobConnId}/reject`)
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken);
    expect(thirdPartyReject.status).toBe(403);

    // Endorsement Rule: No endorsement without accepted connection
    const endorseBeforeAccept = await request(app)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id, skillId: bobTypeScriptSkillId });
    expect(endorseBeforeAccept.status).toBe(403);

    // Bob accepts Alice's connection request
    const acceptRes = await request(app)
      .patch(`/api/v1/connections/${aliceBobConnId}/accept`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.connection.status).toBe('ACCEPTED');

    // Rule 6 & 7: Accepted connection persists and appears for both Alice and Bob
    const aliceList2 = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', alice.cookieHeader);
    const bobList2 = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', bob.cookieHeader);
    expect(aliceList2.body.accepted.map((c: NetworkingConnectionItem) => c.peer.username)).toEqual([
      'bobpatel',
    ]);
    expect(bobList2.body.accepted.map((c: NetworkingConnectionItem) => c.peer.username)).toEqual([
      'alicerivera',
    ]);

    // Connect Charlie with Bob AND Charlie with Alice to establish mutual connections
    const bobToCharlie = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ recipientId: charlie.user.id });
    expect(bobToCharlie.status).toBe(201);
    const charlieAcceptBob = await request(app)
      .patch(`/api/v1/connections/${bobToCharlie.body.connection.id}/accept`)
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken);
    expect(charlieAcceptBob.status).toBe(200);

    // Before Alice connects with Charlie, mutual connections between Alice & Charlie should include Bob!
    const mutualAliceCharlie = await request(app)
      .get(`/api/v1/connections/mutual/${charlie.user.id}`)
      .set('Cookie', alice.cookieHeader);
    expect(mutualAliceCharlie.status).toBe(200);
    expect(
      mutualAliceCharlie.body.mutualConnections.map((m: ProfileConnectionSummary) => m.username),
    ).toEqual(['bobpatel']);

    // Check Charlie's profile seen by Alice also hydrates mutualConnections & connectionState
    const charlieProfileForAlice = await request(app)
      .get('/api/v1/profiles/charliekim')
      .set('Cookie', alice.cookieHeader);
    expect(charlieProfileForAlice.status).toBe(200);
    expect(charlieProfileForAlice.body.profile.connectionState).toBe('NONE');
    expect(
      charlieProfileForAlice.body.profile.mutualConnections.map(
        (m: ProfileConnectionSummary) => m.username,
      ),
    ).toEqual(['bobpatel']);

    // --- Skill Endorsements ---
    // Endorsement Rule: No self-endorsement
    const selfEndorse = await request(app)
      .post('/api/v1/endorsements')
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ recipientId: bob.user.id, skillId: bobTypeScriptSkillId });
    expect(selfEndorse.status).toBe(403);

    // Endorsement Rule: No endorsement of nonexistent skill
    const nonexistentSkill = await request(app)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id, skillId: 'skill_does_not_exist' });
    expect(nonexistentSkill.status).toBe(404);

    // Valid endorsement by connected peer Alice
    const endorseRes = await request(app)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({
        recipientId: bob.user.id,
        skillId: bobTypeScriptSkillId,
        note: 'Led strict TypeScript migration across core APIs.',
      });
    expect(endorseRes.status).toBe(201);
    expect(endorseRes.body.endorsementCount).toBe(1);
    expect(endorseRes.body.endorsement.skillName).toBe('TypeScript');
    const endorsementId = endorseRes.body.endorsement.id as string;

    // Duplicate endorsement for same skill prohibited
    const dupEndorse = await request(app)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id, skillId: bobTypeScriptSkillId });
    expect(dupEndorse.status).toBe(409);

    // Non-endorser cannot remove endorsement
    const bobDeleteAliceEndorse = await request(app)
      .delete(`/api/v1/endorsements/${endorsementId}`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(bobDeleteAliceEndorse.status).toBe(403);

    // Endorser removes own endorsement -> count decrements back to 0
    const removeEndorse = await request(app)
      .delete(`/api/v1/endorsements/${endorsementId}`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(removeEndorse.status).toBe(200);
    expect(removeEndorse.body.endorsementCount).toBe(0);

    // --- Reject & Remove connection rules ---
    const aliceToCharlie = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: charlie.user.id });
    expect(aliceToCharlie.status).toBe(201);
    const aliceCharlieId = aliceToCharlie.body.connection.id as string;

    const charlieReject = await request(app)
      .patch(`/api/v1/connections/${aliceCharlieId}/reject`)
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken);
    expect(charlieReject.status).toBe(200);
    expect(charlieReject.body.status).toBe('DECLINED');

    // Reversed request while DECLINED blocked until removed
    const reversedDeclined = await request(app)
      .post('/api/v1/connections')
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken)
      .send({ recipientId: alice.user.id });
    expect(reversedDeclined.status).toBe(409);

    // Rule 5: Only participants can remove connection
    const charlieRemoveAliceBob = await request(app)
      .delete(`/api/v1/connections/${aliceBobConnId}`)
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken);
    expect(charlieRemoveAliceBob.status).toBe(403);

    // Alice removes connection with Bob -> disappears for both
    const aliceRemoveBob = await request(app)
      .delete(`/api/v1/connections/${aliceBobConnId}`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(aliceRemoveBob.status).toBe(200);

    const aliceListAfter = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', alice.cookieHeader);
    const bobListAfter = await request(app)
      .get('/api/v1/connections')
      .set('Cookie', bob.cookieHeader);
    expect(aliceListAfter.body.accepted).toHaveLength(0);
    expect(
      bobListAfter.body.accepted.map((c: NetworkingConnectionItem) => c.peer.username),
    ).toEqual(['charliekim']);
  });
});
