import http from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type {
  BlogPostRecord,
  ConnectionsOverviewResponse,
  DashboardActivityItem,
  DashboardRelevantArticle,
  DeveloperRecommendation,
  EndorsementMutationResult,
  NetworkingConnectionItem,
  NotificationsFeedResponse,
  PersistedNotificationRecord,
  PersonalizedDashboardResponse,
  PortfolioProjectRecord,
  ProfileConnectionSummary,
  V1NotificationType,
} from '../../../shared/src/types.ts';
import { calculateProfileCompletion } from '../../../shared/src/validation.ts';
import { createApiApp } from '../app.ts';
import { signAccessToken } from '../lib/jwt.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type AuthRepository,
  type GitHubLinkInput,
  type StoredUserRecord,
} from '../repositories/authRepository.ts';
import type { DashboardRepository } from '../repositories/dashboardRepository.ts';
import { BadRequestError, type NetworkRepository } from '../repositories/networkRepository.ts';
import {
  resolveNotificationLink,
  type NotificationRepository,
} from '../repositories/notificationRepository.ts';
import { attachSocketServer } from '../socket/index.ts';
import { RealtimeNotificationHub } from '../socket/realtimeHub.ts';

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
  skillName: string;
  note: string | null;
  createdAt: Date;
}

class InMemoryRealtimePlatformStore
  implements AuthRepository, NetworkRepository, NotificationRepository, DashboardRepository
{
  users = new Map<string, StoredUserRecord>();
  connections: InMemoryConnection[] = [];
  endorsements: InMemoryEndorsement[] = [];
  notifications: PersistedNotificationRecord[] = [];
  activities: Array<{ userId: string } & DashboardActivityItem> = [];
  projects: PortfolioProjectRecord[] = [];
  articles: BlogPostRecord[] = [];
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
      if (u.email === email) throw new ConflictError('Email already exists');
      if (u.profile?.username === username) throw new ConflictError('Username already exists');
    }
    const id = `user_${this.seq++}`;
    const skillId = `skill_ts_${id}`;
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
        headline: 'Full-Stack TypeScript Engineer',
        bio: null,
        location: 'Remote',
        interests: ['TypeScript', 'Distributed Systems'],
        githubHandle: null,
        githubUrl: null,
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: null,
        avatarPublicId: null,
        openToWork: true,
        visibility: 'PUBLIC',
      },
      userSkills: [
        {
          id: `us_${id}`,
          skillId,
          proficiency: 5,
          endorsementCount: 0,
          skill: {
            name: 'TypeScript',
            slug: 'typescript',
            category: 'Languages',
          },
        },
      ],
      oauthAccounts: [],
    };
    this.users.set(id, record);
    this.activities.push({
      id: `act_${this.seq++}`,
      userId: id,
      type: 'USER_REGISTERED',
      entityType: 'USER',
      entityId: id,
      summary: 'Joined DevConnect Pro',
      linkUrl: '/profile',
      createdAt: new Date().toISOString(),
    });
    return record;
  }

  async findOrCreateGitHubUser(input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error(`Unused in realtime test: ${input.githubId}`);
  }

  async updateLastLogin(): Promise<void> {
    // no-op for test store
  }

  async incrementTokenVersion(userId: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.tokenVersion += 1;
    }
  }

  async upsertGitHubAccount(input: GitHubLinkInput): Promise<StoredUserRecord> {
    throw new Error(`Unused in realtime test: ${input.githubId}`);
  }

  async listUserActivities(userId: string, limit = 15) {
    return this.activities
      .filter((a) => a.userId === userId)
      .slice(-limit)
      .reverse()
      .map((a) => ({
        id: a.id,
        type: a.type,
        entityType: a.entityType,
        entityId: a.entityId,
        createdAt: a.createdAt,
      }));
  }

  async recordActivity(
    userId: string,
    type: string,
    entityType: string,
    entityId: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    const summary =
      type === 'CONNECTION_ESTABLISHED'
        ? 'Established a new developer connection'
        : type === 'SKILL_ENDORSED'
          ? `Endorsed peer skill ${String(metadata?.['skillName'] ?? 'TypeScript')}`
          : type;
    this.activities.push({
      id: `act_${this.seq++}`,
      userId,
      type,
      entityType,
      entityId,
      summary,
      linkUrl: '/connections',
      createdAt: new Date().toISOString(),
    });
  }

  private pushNotification(params: {
    recipientId: string;
    actorId: string;
    type: V1NotificationType;
    message: string;
  }): PersistedNotificationRecord {
    const actor = this.users.get(params.actorId);
    const actorUsername = actor?.profile?.username ?? 'developer';
    const record: PersistedNotificationRecord = {
      id: `notif_${this.seq++}`,
      recipientId: params.recipientId,
      actorId: params.actorId,
      actorUsername,
      actorDisplayName: actor?.profile?.displayName ?? 'Developer',
      actorAvatarUrl: actor?.profile?.avatarUrl ?? null,
      type: params.type,
      message: params.message,
      read: false,
      linkUrl: resolveNotificationLink(params.type, actorUsername),
      createdAt: new Date().toISOString(),
    };
    this.notifications.unshift(record);
    return record;
  }

  private toConnectionItem(conn: InMemoryConnection, viewerId: string): NetworkingConnectionItem {
    const peerId = conn.requesterId === viewerId ? conn.recipientId : conn.requesterId;
    const peer = this.users.get(peerId);
    return {
      id: conn.id,
      requesterId: conn.requesterId,
      recipientId: conn.recipientId,
      status: conn.status,
      direction: conn.requesterId === viewerId ? 'OUTGOING' : 'INCOMING',
      peer: {
        userId: peerId,
        username: peer?.profile?.username ?? 'developer',
        displayName: peer?.profile?.displayName ?? 'Developer',
        headline: peer?.profile?.headline ?? null,
        location: peer?.profile?.location ?? null,
        avatarUrl: peer?.profile?.avatarUrl ?? null,
        topSkills: (peer?.userSkills ?? []).map((us) => us.skill.name),
      },
      mutualConnections: [],
      mutualCount: 0,
      createdAt: conn.createdAt.toISOString(),
      updatedAt: conn.updatedAt.toISOString(),
    };
  }

  async listConnections(viewerUserId: string): Promise<ConnectionsOverviewResponse> {
    const mine = this.connections.filter(
      (c) => c.requesterId === viewerUserId || c.recipientId === viewerUserId,
    );
    return {
      accepted: mine
        .filter((c) => c.status === 'ACCEPTED')
        .map((c) => this.toConnectionItem(c, viewerUserId)),
      incoming: mine
        .filter((c) => c.status === 'PENDING' && c.recipientId === viewerUserId)
        .map((c) => this.toConnectionItem(c, viewerUserId)),
      sent: mine
        .filter((c) => c.status === 'PENDING' && c.requesterId === viewerUserId)
        .map((c) => this.toConnectionItem(c, viewerUserId)),
    };
  }

  async getMutualConnections(): Promise<ProfileConnectionSummary[]> {
    return [];
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }> {
    if (requesterId === recipientId) {
      throw new BadRequestError('Cannot connect with yourself');
    }
    const requester = this.users.get(requesterId);
    const recipient = this.users.get(recipientId);
    if (!requester || !recipient) {
      throw new NotFoundError('User not found');
    }
    const duplicate = this.connections.find(
      (c) =>
        ((c.requesterId === requesterId && c.recipientId === recipientId) ||
          (c.requesterId === recipientId && c.recipientId === requesterId)) &&
        c.status !== 'DECLINED',
    );
    if (duplicate) {
      throw new ConflictError('Connection already exists');
    }

    const conn: InMemoryConnection = {
      id: `conn_${this.seq++}`,
      requesterId,
      recipientId,
      status: 'PENDING',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.connections.push(conn);

    const notification = this.pushNotification({
      recipientId,
      actorId: requesterId,
      type: 'CONNECTION_REQUEST',
      message: `${requester.profile?.displayName ?? 'Developer'} sent you a connection request.`,
    });

    return {
      ...this.toConnectionItem(conn, requesterId),
      notification,
    };
  }

  async acceptConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }> {
    const conn = this.connections.find((c) => c.id === connectionId);
    if (!conn) throw new NotFoundError('Connection request not found');
    if (conn.recipientId !== actorUserId) {
      throw new ForbiddenError('Only recipient can accept');
    }
    conn.status = 'ACCEPTED';
    conn.updatedAt = new Date();

    const actor = this.users.get(actorUserId);
    const notification = this.pushNotification({
      recipientId: conn.requesterId,
      actorId: actorUserId,
      type: 'CONNECTION_ACCEPTED',
      message: `${actor?.profile?.displayName ?? 'Developer'} accepted your connection request.`,
    });

    await this.recordActivity(actorUserId, 'CONNECTION_ESTABLISHED', 'CONNECTION', conn.id);
    await this.recordActivity(conn.requesterId, 'CONNECTION_ESTABLISHED', 'CONNECTION', conn.id);

    return {
      ...this.toConnectionItem(conn, actorUserId),
      notification,
    };
  }

  async rejectConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<{ id: string; status: 'DECLINED' }> {
    const conn = this.connections.find((c) => c.id === connectionId);
    if (!conn) throw new NotFoundError('Connection not found');
    if (conn.recipientId !== actorUserId) throw new ForbiddenError('Forbidden');
    conn.status = 'DECLINED';
    return { id: conn.id, status: 'DECLINED' };
  }

  async removeConnection(connectionId: string, actorUserId: string): Promise<void> {
    const idx = this.connections.findIndex((c) => c.id === connectionId);
    if (idx === -1) throw new NotFoundError('Connection not found');
    const conn = this.connections[idx];
    if (conn.requesterId !== actorUserId && conn.recipientId !== actorUserId) {
      throw new ForbiddenError('Forbidden');
    }
    this.connections.splice(idx, 1);
  }

  async createEndorsement(
    endorserId: string,
    input: { recipientId: string; skillId: string; note?: string },
  ): Promise<EndorsementMutationResult & { notification?: PersistedNotificationRecord }> {
    const accepted = this.connections.some(
      (c) =>
        c.status === 'ACCEPTED' &&
        ((c.requesterId === endorserId && c.recipientId === input.recipientId) ||
          (c.requesterId === input.recipientId && c.recipientId === endorserId)),
    );
    if (!accepted) {
      throw new ForbiddenError('Accepted connection required');
    }
    const recipient = this.users.get(input.recipientId);
    const skillEntry = (recipient?.userSkills ?? []).find((us) => us.skillId === input.skillId);
    if (!recipient || !skillEntry) {
      throw new NotFoundError('Skill not found on recipient');
    }

    const endorser = this.users.get(endorserId);
    const endorsement: InMemoryEndorsement = {
      id: `end_${this.seq++}`,
      endorserId,
      recipientId: input.recipientId,
      skillId: input.skillId,
      skillName: skillEntry.skill.name,
      note: input.note ?? null,
      createdAt: new Date(),
    };
    this.endorsements.push(endorsement);

    const notification = this.pushNotification({
      recipientId: input.recipientId,
      actorId: endorserId,
      type: 'ENDORSEMENT',
      message: `${endorser?.profile?.displayName ?? 'Developer'} endorsed your ${skillEntry.skill.name} skill.`,
    });

    await this.recordActivity(endorserId, 'SKILL_ENDORSED', 'ENDORSEMENT', endorsement.id, {
      skillName: skillEntry.skill.name,
    });

    const endorsementCount = this.endorsements.filter(
      (e) => e.recipientId === input.recipientId && e.skillId === input.skillId,
    ).length;

    return {
      endorsement: {
        id: endorsement.id,
        endorserId,
        endorserUsername: endorser?.profile?.username ?? 'developer',
        endorserDisplayName: endorser?.profile?.displayName ?? 'Developer',
        skillId: input.skillId,
        skillName: skillEntry.skill.name,
        note: endorsement.note,
        createdAt: endorsement.createdAt.toISOString(),
      },
      endorsementCount,
      notification,
    };
  }

  async removeEndorsement(): Promise<{
    id: string;
    recipientId: string;
    skillId: string;
    endorsementCount: number;
  }> {
    throw new Error('Unused in realtime test');
  }

  async listNotifications(recipientId: string, limit = 40): Promise<NotificationsFeedResponse> {
    const mine = this.notifications
      .filter((n) => n.recipientId === recipientId)
      .slice(0, limit);
    const unreadCount = this.notifications.filter(
      (n) => n.recipientId === recipientId && !n.read,
    ).length;
    return { notifications: mine, unreadCount };
  }

  async markAsRead(
    notificationId: string,
    recipientId: string,
  ): Promise<{ notification: PersistedNotificationRecord; unreadCount: number }> {
    const found = this.notifications.find((n) => n.id === notificationId);
    if (!found) throw new NotFoundError('Notification not found.');
    if (found.recipientId !== recipientId) {
      throw new ForbiddenError('Cannot modify another developer notifications.');
    }
    found.read = true;
    const unreadCount = this.notifications.filter(
      (n) => n.recipientId === recipientId && !n.read,
    ).length;
    return { notification: found, unreadCount };
  }

  async markAllAsRead(recipientId: string): Promise<{ updatedCount: number; unreadCount: number }> {
    let updatedCount = 0;
    for (const n of this.notifications) {
      if (n.recipientId === recipientId && !n.read) {
        n.read = true;
        updatedCount += 1;
      }
    }
    return { updatedCount, unreadCount: 0 };
  }

  async getDashboard(userId: string): Promise<PersonalizedDashboardResponse> {
    const user = this.users.get(userId);
    if (!user || !user.profile) throw new NotFoundError('User not found');

    const profile = user.profile;
    const userSkills = user.userSkills ?? [];
    const profileCompletion = calculateProfileCompletion({
      headline: profile.headline,
      bio: profile.bio,
      location: profile.location,
      avatarUrl: profile.avatarUrl,
      githubUrl: profile.githubUrl,
      linkedinUrl: profile.linkedinUrl,
      websiteUrl: profile.websiteUrl,
      skillsCount: userSkills.length,
      interestsCount: profile.interests.length,
    });

    const ownProjects = this.projects.filter((p) => p.ownerId === userId);
    const ownArticles = this.articles.filter((a) => a.authorId === userId);
    const acceptedConnections = this.connections.filter(
      (c) => c.status === 'ACCEPTED' && (c.requesterId === userId || c.recipientId === userId),
    ).length;
    const pendingIncomingConnections = this.connections.filter(
      (c) => c.status === 'PENDING' && c.recipientId === userId,
    ).length;
    const receivedEndorsements = this.endorsements.filter((e) => e.recipientId === userId).length;
    const unreadNotifications = this.notifications.filter(
      (n) => n.recipientId === userId && !n.read,
    ).length;

    const recentActivity = this.activities
      .filter((a) => a.userId === userId)
      .slice(-10)
      .reverse()
      .map(({ userId: _u, ...rest }) => rest);

    const userKeywords = new Set<string>([
      ...userSkills.map((s) => s.skill.name.toLowerCase()),
      ...profile.interests.map((i) => i.toLowerCase()),
    ]);

    const relevantArticles: DashboardRelevantArticle[] = this.articles
      .filter((a) => a.status === 'PUBLISHED' && a.authorId !== userId)
      .map((a) => {
        const matchedTags = a.tags.filter((t) => userKeywords.has(t.toLowerCase()));
        return {
          id: a.id,
          title: a.title,
          slug: a.slug,
          excerpt: a.summary,
          authorUsername: a.authorUsername,
          authorDisplayName: a.authorDisplayName,
          tags: a.tags,
          matchedTags,
          readingTimeMinutes: a.readingTimeMinutes,
          publishedAt: a.publishedAt ?? a.createdAt,
        };
      })
      .sort((a, b) => b.matchedTags.length - a.matchedTags.length);

    const suggestedDevelopers: DeveloperRecommendation[] = [];
    for (const candidate of this.users.values()) {
      if (candidate.id === userId || !candidate.profile) continue;
      const connected = this.connections.some(
        (c) =>
          c.status !== 'DECLINED' &&
          ((c.requesterId === userId && c.recipientId === candidate.id) ||
            (c.requesterId === candidate.id && c.recipientId === userId)),
      );
      if (connected) continue;
      suggestedDevelopers.push({
        developer: {
          userId: candidate.id,
          username: candidate.profile.username,
          displayName: candidate.profile.displayName,
          headline: candidate.profile.headline,
          location: candidate.profile.location,
          avatarUrl: candidate.profile.avatarUrl,
          interests: candidate.profile.interests,
          openToWork: candidate.profile.openToWork,
          topSkills: (candidate.userSkills ?? []).map((s) => s.skill.name),
          featuredProject: null,
          connectionState: 'NONE',
          joinedAt: candidate.createdAt.toISOString(),
        },
        score: 20,
        reasons: [
          {
            type: 'shared_skill',
            label: 'Shared skills',
            items: ['TypeScript'],
          },
        ],
        summary: 'Shared skills: TypeScript',
      });
    }

    return {
      profileCompletion,
      stats: {
        totalProjects: ownProjects.length,
        publishedProjects: ownProjects.filter((p) => p.status === 'PUBLISHED').length,
        featuredProjects: ownProjects.filter((p) => p.featured).length,
        publishedArticles: ownArticles.filter((a) => a.status === 'PUBLISHED').length,
        draftArticles: ownArticles.filter((a) => a.status === 'DRAFT').length,
        acceptedConnections,
        pendingIncomingConnections,
        receivedEndorsements,
        unreadNotifications,
      },
      recentActivity,
      suggestedDevelopers,
      relevantArticles,
      recentProjects: ownProjects,
      recentArticles: ownArticles,
    };
  }
}

function extractCookies(res: request.Response): {
  cookieHeader: string;
  csrfToken: string;
} {
  const rawSetCookie = res.headers['set-cookie'];
  const list = Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie].filter(Boolean);
  let csrfToken = '';
  const pairs: string[] = [];
  for (const cookie of list) {
    const first = String(cookie).split(';')[0];
    pairs.push(first);
    if (first.startsWith('devconnect_csrf=')) {
      csrfToken = decodeURIComponent(first.split('=')[1] || '');
    }
  }
  return { cookieHeader: pairs.join('; '), csrfToken };
}

function connectSocket(baseUrl: string, cookieHeader: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: {
        cookie: cookieHeader,
      },
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connection timed out'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe('Real-Time Notifications (Socket.IO + PostgreSQL Sync) & Personalized Dashboard', () => {
  let store: InMemoryRealtimePlatformStore;
  let realtimeHub: RealtimeNotificationHub;
  let httpServer: http.Server;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];

  beforeEach(async () => {
    store = new InMemoryRealtimePlatformStore();
    realtimeHub = new RealtimeNotificationHub();
    const app = createApiApp({
      authRepo: store,
      networkRepo: store,
      notificationRepo: store,
      dashboardRepo: store,
      realtimeHub,
      rateLimitMax: 200,
    });
    httpServer = http.createServer(app);
    attachSocketServer(httpServer, {
      authRepo: store,
      notificationRepo: store,
      realtimeHub,
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterEach(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    openSockets.length = 0;
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  async function registerAccount(displayName: string, username: string, email: string) {
    const res = await request(httpServer).post('/api/v1/auth/register').send({
      displayName,
      username,
      email,
      password: 'StrongPassword123!',
    });
    expect(res.status).toBe(201);
    const { cookieHeader, csrfToken } = extractCookies(res);
    return {
      user: res.body.user as { id: string; username: string; displayName: string },
      cookieHeader,
      csrfToken,
    };
  }

  it('rejects unauthenticated and revoked Socket.IO handshakes', async () => {
    await expect(
      new Promise<string>((resolve, reject) => {
        const unauthSocket = ioClient(baseUrl, {
          path: '/socket.io',
          transports: ['websocket'],
          reconnection: false,
        });
        unauthSocket.once('connect', () => {
          unauthSocket.disconnect();
          reject(new Error('Should not have connected without auth'));
        });
        unauthSocket.once('connect_error', (err) => {
          unauthSocket.disconnect();
          resolve(err.message);
        });
      }),
    ).resolves.toMatch(/UNAUTHORIZED|INVALID_TOKEN/);

    const alice = await registerAccount('Alice Rivera', 'alicerivera', 'alice@example.com');
    const { token: staleToken } = signAccessToken({
      sub: alice.user.id,
      email: 'alice@example.com',
      tokenVersion: 99,
    });

    await expect(
      new Promise<string>((resolve, reject) => {
        const revokedSocket = ioClient(baseUrl, {
          path: '/socket.io',
          transports: ['websocket'],
          auth: { token: staleToken },
          reconnection: false,
        });
        revokedSocket.once('connect', () => {
          revokedSocket.disconnect();
          reject(new Error('Should not have connected with revoked tokenVersion'));
        });
        revokedSocket.once('connect_error', (err) => {
          revokedSocket.disconnect();
          resolve(err.message);
        });
      }),
    ).resolves.toBe('SESSION_REVOKED');
  });

  it('delivers room-isolated real-time events, preserves offline notifications on reconnect, and enforces ownership on read', async () => {
    const alice = await registerAccount('Alice Rivera', 'alicerivera', 'alice@example.com');
    const bob = await registerAccount('Bob Patel', 'bobpatel', 'bob@example.com');
    const charlie = await registerAccount('Charlie Kim', 'charliekim', 'charlie@example.com');

    const aliceSocket = await connectSocket(baseUrl, alice.cookieHeader);
    const bobSocket = await connectSocket(baseUrl, bob.cookieHeader);
    const charlieSocket = await connectSocket(baseUrl, charlie.cookieHeader);
    openSockets.push(aliceSocket, bobSocket, charlieSocket);

    let charlieReceivedCount = 0;
    charlieSocket.on('notification:new', () => {
      charlieReceivedCount += 1;
    });

    // 1. Alice sends connection request -> Bob receives live notification:new in user:<bobId>
    const bobNotifPromise = waitForEvent<{ notification: PersistedNotificationRecord }>(
      bobSocket,
      'notification:new',
    );
    const reqRes = await request(httpServer)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id });

    expect(reqRes.status).toBe(201);
    const bobLiveEvent = await bobNotifPromise;
    expect(bobLiveEvent.notification.type).toBe('CONNECTION_REQUEST');
    expect(bobLiveEvent.notification.recipientId).toBe(bob.user.id);
    expect(bobLiveEvent.notification.linkUrl).toBe('/connections?tab=incoming');
    expect(charlieReceivedCount).toBe(0);

    // 2. Bob goes offline; Charlie sends Bob a connection request while Bob is disconnected
    bobSocket.disconnect();
    const charlieReqRes = await request(httpServer)
      .post('/api/v1/connections')
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken)
      .send({ recipientId: bob.user.id });
    expect(charlieReqRes.status).toBe(201);

    // 3. Bob reconnects -> receives persisted notifications:sync with unreadCount === 2
    const bobReconnectSyncPromise = new Promise<NotificationsFeedResponse>((resolve, reject) => {
      const s = ioClient(baseUrl, {
        path: '/socket.io',
        transports: ['websocket'],
        extraHeaders: { cookie: bob.cookieHeader },
        reconnection: false,
      });
      openSockets.push(s);
      s.once('notifications:sync', (feed: NotificationsFeedResponse) => resolve(feed));
      s.once('connect_error', reject);
    });

    const syncedFeed = await bobReconnectSyncPromise;
    expect(syncedFeed.unreadCount).toBe(2);
    expect(syncedFeed.notifications).toHaveLength(2);

    const bobSocket2 = openSockets[openSockets.length - 1];

    // 4. Bob accepts Alice's connection -> Alice receives live CONNECTION_ACCEPTED notification
    const aliceAcceptNotifPromise = waitForEvent<{ notification: PersistedNotificationRecord }>(
      aliceSocket,
      'notification:new',
    );
    const acceptRes = await request(httpServer)
      .patch(`/api/v1/connections/${reqRes.body.connection.id}/accept`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(acceptRes.status).toBe(200);

    const aliceAcceptedEvent = await aliceAcceptNotifPromise;
    expect(aliceAcceptedEvent.notification.type).toBe('CONNECTION_ACCEPTED');
    expect(aliceAcceptedEvent.notification.linkUrl).toBe('/developers/bobpatel');

    // 5. Alice endorses Bob's TypeScript skill -> Bob receives live ENDORSEMENT notification
    const bobEndorsePromise = waitForEvent<{ notification: PersistedNotificationRecord }>(
      bobSocket2,
      'notification:new',
    );
    const bobSkillId = store.users.get(bob.user.id)!.userSkills![0]!.skillId;
    const endorseRes = await request(httpServer)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id, skillId: bobSkillId, note: 'Production Rust/TS craftsmanship' });
    expect(endorseRes.status).toBe(201);

    const bobEndorseEvent = await bobEndorsePromise;
    expect(bobEndorseEvent.notification.type).toBe('ENDORSEMENT');
    expect(bobEndorseEvent.notification.linkUrl).toBe('/profile');

    // 6. Ownership check: Alice cannot mark Bob's notification read
    const forbiddenMark = await request(httpServer)
      .patch(`/api/v1/notifications/${bobEndorseEvent.notification.id}/read`)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(forbiddenMark.status).toBe(403);

    // 7. Bob marks single notification read and reconciles unread count (3 -> 2)
    const bobReadEventPromise = waitForEvent<{ id: string; unreadCount: number }>(
      bobSocket2,
      'notification:read',
    );
    const markOneRes = await request(httpServer)
      .patch(`/api/v1/notifications/${bobEndorseEvent.notification.id}/read`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(markOneRes.status).toBe(200);
    expect(markOneRes.body.unreadCount).toBe(2);
    const readSocketEvent = await bobReadEventPromise;
    expect(readSocketEvent).toEqual({
      id: bobEndorseEvent.notification.id,
      unreadCount: 2,
    });

    // 8. Bob marks all notifications read -> unreadCount === 0
    const bobReadAllPromise = waitForEvent<{ unreadCount: number }>(
      bobSocket2,
      'notification:read_all',
    );
    const markAllRes = await request(httpServer)
      .patch('/api/v1/notifications/read-all')
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);
    expect(markAllRes.status).toBe(200);
    expect(markAllRes.body.unreadCount).toBe(0);
    const readAllEvent = await bobReadAllPromise;
    expect(readAllEvent.unreadCount).toBe(0);
    expect(charlieReceivedCount).toBe(0);
  });

  it('serves personalized dashboard metrics backed by real PostgreSQL records without fabricated data', async () => {
    const alice = await registerAccount('Alice Rivera', 'alicerivera', 'alice@example.com');
    const bob = await registerAccount('Bob Patel', 'bobpatel', 'bob@example.com');
    const charlie = await registerAccount('Charlie Kim', 'charliekim', 'charlie@example.com');

    // Connect Alice <-> Bob, and let Charlie send pending request to Bob
    const abReq = await request(httpServer)
      .post('/api/v1/connections')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id });
    await request(httpServer)
      .patch(`/api/v1/connections/${abReq.body.connection.id}/accept`)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken);

    await request(httpServer)
      .post('/api/v1/connections')
      .set('Cookie', charlie.cookieHeader)
      .set('X-CSRF-Token', charlie.csrfToken)
      .send({ recipientId: bob.user.id });

    // Alice endorses Bob
    const bobSkillId = store.users.get(bob.user.id)!.userSkills![0]!.skillId;
    await request(httpServer)
      .post('/api/v1/endorsements')
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ recipientId: bob.user.id, skillId: bobSkillId });

    // Seed Bob's projects & articles + Alice's matching technical article
    store.projects.push(
      {
        id: 'proj_1',
        ownerId: bob.user.id,
        ownerUsername: 'bobpatel',
        ownerDisplayName: 'Bob Patel',
        title: 'Realtime Event Router',
        slug: 'realtime-event-router',
        summary: 'Deterministic pub/sub relay',
        description: 'Built with TypeScript and Socket.IO',
        repositoryUrl: 'https://github.com/bobpatel/router',
        liveUrl: null,
        imageUrl: null,
        imagePublicId: null,
        techStack: ['TypeScript', 'Socket.IO'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: true,
        githubRepoId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'proj_2',
        ownerId: bob.user.id,
        ownerUsername: 'bobpatel',
        ownerDisplayName: 'Bob Patel',
        title: 'Internal CLI Draft',
        slug: 'internal-cli-draft',
        summary: 'Work in progress',
        description: 'Draft CLI tooling',
        repositoryUrl: null,
        liveUrl: null,
        imageUrl: null,
        imagePublicId: null,
        techStack: ['Node.js'],
        status: 'DRAFT',
        visibility: 'PRIVATE',
        featured: false,
        githubRepoId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    );

    store.articles.push(
      {
        id: 'blog_bob_pub',
        authorId: bob.user.id,
        authorUsername: 'bobpatel',
        authorDisplayName: 'Bob Patel',
        authorHeadline: 'Full-Stack TypeScript Engineer',
        authorAvatarUrl: null,
        title: 'Zero-Downtime Socket Sync',
        slug: 'zero-downtime-socket-sync',
        summary: 'Ensuring guaranteed delivery on reconnect.',
        content: '# Zero-Downtime Socket Sync',
        tags: ['TypeScript', 'Socket.IO'],
        readingTimeMinutes: 4,
        status: 'PUBLISHED',
        publishedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'blog_alice_match',
        authorId: alice.user.id,
        authorUsername: 'alicerivera',
        authorDisplayName: 'Alice Rivera',
        authorHeadline: 'Distributed Systems Engineer',
        authorAvatarUrl: null,
        title: 'TypeScript Patterns for Event-Driven APIs',
        slug: 'typescript-patterns-event-apis',
        summary: 'Strongly typed realtime contracts across shared packages.',
        content: '# TypeScript Patterns',
        tags: ['TypeScript', 'Architecture'],
        readingTimeMinutes: 6,
        status: 'PUBLISHED',
        publishedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    );

    const dashRes = await request(httpServer)
      .get('/api/v1/dashboard')
      .set('Cookie', bob.cookieHeader);

    expect(dashRes.status).toBe(200);
    const body = dashRes.body as PersonalizedDashboardResponse;

    expect(body.profileCompletion.score).toBeGreaterThan(0);
    expect(body.stats).toEqual({
      totalProjects: 2,
      publishedProjects: 1,
      featuredProjects: 1,
      publishedArticles: 1,
      draftArticles: 0,
      acceptedConnections: 1,
      pendingIncomingConnections: 1,
      receivedEndorsements: 1,
      unreadNotifications: 3, // Alice request + Charlie request + Alice endorsement
    });
    expect(body.recentActivity.some((a) => a.type === 'CONNECTION_ESTABLISHED')).toBe(true);
    expect(body.relevantArticles.map((a) => a.slug)).toContain('typescript-patterns-event-apis');
    expect(body.relevantArticles[0].matchedTags).toContain('TypeScript');
    expect(body.suggestedDevelopers).toEqual([]); // Alice is connected, Charlie has pending request
  });
});
