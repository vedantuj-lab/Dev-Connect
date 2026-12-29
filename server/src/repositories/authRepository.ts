import { Prisma, type PrismaClient } from '@prisma/client';
import type { AuthenticatedUser } from '../../../shared/src/types.ts';
import { calculateProfileCompletion } from '../../../shared/src/validation.ts';

export class ConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(message: string) {
    super(message);
  }
}

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
  constructor(message: string) {
    super(message);
  }
}

export class NotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(message: string) {
    super(message);
  }
}

export interface StoredUserRecord {
  id: string;
  email: string;
  passwordHash: string | null;
  emailVerified: boolean;
  tokenVersion: number;
  createdAt: Date;
  profile: {
    username: string;
    displayName: string;
    headline: string | null;
    bio: string | null;
    location: string | null;
    interests: string[];
    githubHandle: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    websiteUrl: string | null;
    avatarUrl: string | null;
    avatarPublicId: string | null;
    openToWork: boolean;
    visibility: 'PUBLIC' | 'PRIVATE';
  } | null;
  userSkills?: Array<{
    id: string;
    skillId: string;
    proficiency: number;
    endorsementCount: number;
    skill: {
      name: string;
      slug: string;
      category: string | null;
    };
  }>;
  oauthAccounts: Array<{
    provider: string;
    providerAccountId: string;
    expiresAt: Date | null;
  }>;
}

export interface GitHubLinkInput {
  linkUserId?: string;
  githubId: string;
  email: string | null;
  emailVerified: boolean;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  bio: string | null;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scope: string | null;
}

export interface AuthRepository {
  isReady(): boolean;
  findUserByEmail(email: string): Promise<StoredUserRecord | null>;
  findUserById(id: string): Promise<StoredUserRecord | null>;
  createEmailUser(input: {
    email: string;
    passwordHash: string;
    displayName: string;
    username: string;
  }): Promise<StoredUserRecord>;
  updateLastLogin(userId: string): Promise<void>;
  incrementTokenVersion(userId: string): Promise<void>;
  upsertGitHubAccount(input: GitHubLinkInput): Promise<StoredUserRecord>;
  unlinkGitHubAccount?(userId: string): Promise<StoredUserRecord>;
  listUserActivities(userId: string, limit?: number): Promise<
    Array<{
      id: string;
      type: string;
      entityType: string;
      entityId: string;
      createdAt: string;
    }>
  >;
}

export function toAuthenticatedUser(record: StoredUserRecord): AuthenticatedUser {
  const profile = record.profile;
  const hasGithub = record.oauthAccounts.some((acc) => acc.provider === 'github');
  const skills = (record.userSkills ?? []).map((us) => ({
    id: us.id,
    skillId: us.skillId,
    name: us.skill.name,
    slug: us.skill.slug,
    category: us.skill.category,
    proficiency: us.proficiency,
    endorsementCount: us.endorsementCount,
  }));
  const interests = profile?.interests ?? [];

  return {
    id: record.id,
    email: record.email,
    emailVerified: record.emailVerified,
    username: profile?.username ?? record.email.split('@')[0] ?? 'developer',
    displayName: profile?.displayName ?? 'Developer',
    headline: profile?.headline ?? null,
    bio: profile?.bio ?? null,
    location: profile?.location ?? null,
    interests,
    githubHandle: profile?.githubHandle ?? null,
    githubUrl: profile?.githubUrl ?? (profile?.githubHandle ? `https://github.com/${profile.githubHandle}` : null),
    linkedinUrl: profile?.linkedinUrl ?? null,
    websiteUrl: profile?.websiteUrl ?? null,
    avatarUrl: profile?.avatarUrl ?? null,
    avatarPublicId: profile?.avatarPublicId ?? null,
    openToWork: profile?.openToWork ?? false,
    visibility: profile?.visibility ?? 'PUBLIC',
    githubLinked: hasGithub,
    skills,
    profileCompletion: calculateProfileCompletion({
      displayName: profile?.displayName,
      avatarUrl: profile?.avatarUrl,
      headline: profile?.headline,
      bio: profile?.bio,
      location: profile?.location,
      skillsCount: skills.length,
      interestsCount: interests.length,
      githubUrl: profile?.githubUrl,
      githubHandle: profile?.githubHandle,
      linkedinUrl: profile?.linkedinUrl,
      websiteUrl: profile?.websiteUrl,
    }),
    createdAt: record.createdAt.toISOString(),
  };
}

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly getClient: () => PrismaClient | null) {}

  isReady(): boolean {
    return this.getClient() !== null;
  }

  private client(): PrismaClient {
    const c = this.getClient();
    if (!c) {
      throw new Error('PostgreSQL DATABASE_URL is not configured.');
    }
    return c;
  }

  private readonly userInclude = {
    profile: {
      select: {
        username: true,
        displayName: true,
        headline: true,
        bio: true,
        location: true,
        interests: true,
        githubHandle: true,
        githubUrl: true,
        linkedinUrl: true,
        websiteUrl: true,
        avatarUrl: true,
        avatarPublicId: true,
        openToWork: true,
        visibility: true,
      },
    },
    userSkills: {
      select: {
        id: true,
        skillId: true,
        proficiency: true,
        endorsementCount: true,
        skill: {
          select: {
            name: true,
            slug: true,
            category: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    },
    oauthAccounts: {
      select: {
        provider: true,
        providerAccountId: true,
        expiresAt: true,
      },
    },
  } as const;

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    return this.client().user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: this.userInclude,
    });
  }

  async findUserById(id: string): Promise<StoredUserRecord | null> {
    return this.client().user.findUnique({
      where: { id },
      include: this.userInclude,
    });
  }

  async createEmailUser(input: {
    email: string;
    passwordHash: string;
    displayName: string;
    username: string;
  }): Promise<StoredUserRecord> {
    const normalizedEmail = input.email.toLowerCase().trim();
    const normalizedUsername = input.username.toLowerCase().trim();

    try {
      return await this.client().$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash: input.passwordHash,
            emailVerified: false,
            profile: {
              create: {
                username: normalizedUsername,
                displayName: input.displayName.trim(),
                openToWork: true,
                visibility: 'PUBLIC',
              },
            },
          },
          include: this.userInclude,
        });

        await tx.activity.create({
          data: {
            userId: user.id,
            type: 'USER_REGISTERED',
            entityType: 'User',
            entityId: user.id,
            metadata: { method: 'email' },
          },
        });

        return user;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : '';
        if (target.includes('username')) {
          throw new ConflictError('An account with that username already exists.');
        }
        throw new ConflictError('An account with that email address already exists.');
      }
      throw err;
    }
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.client().user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async incrementTokenVersion(userId: string): Promise<void> {
    await this.client().user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  async upsertGitHubAccount(input: GitHubLinkInput): Promise<StoredUserRecord> {
    const db = this.client();

    return db.$transaction(async (tx) => {
      // 1. Existing OAuth link for this GitHub account
      const existingOAuth = await tx.oAuthAccount.findUnique({
        where: {
          provider_providerAccountId: {
            provider: 'github',
            providerAccountId: input.githubId,
          },
        },
        include: {
          user: { include: this.userInclude },
        },
      });

      if (existingOAuth) {
        if (input.linkUserId && existingOAuth.userId !== input.linkUserId) {
          throw new ConflictError('This GitHub account is already linked to another user.');
        }
        await tx.oAuthAccount.update({
          where: { id: existingOAuth.id },
          data: {
            accessToken: input.accessToken,
            refreshToken: input.refreshToken,
            expiresAt: input.expiresAt,
            scope: input.scope,
          },
        });
        await tx.user.update({
          where: { id: existingOAuth.userId },
          data: { lastLoginAt: new Date() },
        });
        return (await tx.user.findUnique({
          where: { id: existingOAuth.userId },
          include: this.userInclude,
        }))!;
      }

      // 2. Explicit account linking by an already-authenticated user
      if (input.linkUserId) {
        await tx.oAuthAccount.upsert({
          where: {
            userId_provider: {
              userId: input.linkUserId,
              provider: 'github',
            },
          },
          update: {
            providerAccountId: input.githubId,
            accessToken: input.accessToken,
            refreshToken: input.refreshToken,
            expiresAt: input.expiresAt,
            scope: input.scope,
          },
          create: {
            userId: input.linkUserId,
            provider: 'github',
            providerAccountId: input.githubId,
            accessToken: input.accessToken,
            refreshToken: input.refreshToken,
            expiresAt: input.expiresAt,
            scope: input.scope,
          },
        });

        await tx.profile.updateMany({
          where: { userId: input.linkUserId, githubHandle: null },
          data: { githubHandle: input.login },
        });

        await tx.activity.create({
          data: {
            userId: input.linkUserId,
            type: 'GITHUB_LINKED',
            entityType: 'OAuthAccount',
            entityId: input.githubId,
            metadata: { login: input.login },
          },
        });

        return (await tx.user.findUnique({
          where: { id: input.linkUserId },
          include: this.userInclude,
        }))!;
      }

      // 3. New sign-in via GitHub — verify email safety before linking
      const normalizedEmail = (input.email || `${input.login}@users.noreply.github.com`)
        .toLowerCase()
        .trim();

      const existingByEmail = await tx.user.findUnique({
        where: { email: normalizedEmail },
        include: this.userInclude,
      });

      if (existingByEmail) {
        // Prevent account takeover if existing account has not verified its email
        if (!input.emailVerified || !existingByEmail.emailVerified) {
          throw new ConflictError(
            'An account with this email already exists. Sign in with your email password first, then link GitHub in Account Settings.',
          );
        }

        await tx.oAuthAccount.create({
          data: {
            userId: existingByEmail.id,
            provider: 'github',
            providerAccountId: input.githubId,
            accessToken: input.accessToken,
            refreshToken: input.refreshToken,
            expiresAt: input.expiresAt,
            scope: input.scope,
          },
        });

        await tx.activity.create({
          data: {
            userId: existingByEmail.id,
            type: 'GITHUB_LINKED',
            entityType: 'OAuthAccount',
            entityId: input.githubId,
            metadata: { login: input.login },
          },
        });

        return (await tx.user.findUnique({
          where: { id: existingByEmail.id },
          include: this.userInclude,
        }))!;
      }

      // 4. Create brand-new user + profile + OAuthAccount
      const cleanLogin = input.login.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 30) || 'dev';
      const existingUsername = await tx.profile.findUnique({ where: { username: cleanLogin } });
      const finalUsername = existingUsername
        ? `${cleanLogin}-${input.githubId.slice(-4)}`
        : cleanLogin;

      const created = await tx.user.create({
        data: {
          email: normalizedEmail,
          emailVerified: input.emailVerified,
          lastLoginAt: new Date(),
          profile: {
            create: {
              username: finalUsername,
              displayName: (input.name || input.login).slice(0, 80),
              bio: input.bio?.slice(0, 1000) ?? null,
              githubHandle: input.login,
              avatarUrl: input.avatarUrl,
              openToWork: true,
              visibility: 'PUBLIC',
            },
          },
          oauthAccounts: {
            create: {
              provider: 'github',
              providerAccountId: input.githubId,
              accessToken: input.accessToken,
              refreshToken: input.refreshToken,
              expiresAt: input.expiresAt,
              scope: input.scope,
            },
          },
        },
        include: this.userInclude,
      });

      await tx.activity.create({
        data: {
          userId: created.id,
          type: 'USER_REGISTERED',
          entityType: 'User',
          entityId: created.id,
          metadata: { method: 'github', login: input.login },
        },
      });

      return created;
    });
  }

  async unlinkGitHubAccount(userId: string): Promise<StoredUserRecord> {
    const db = this.client();
    return db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: this.userInclude,
      });
      if (!user) {
        throw new NotFoundError('Developer account not found.');
      }

      const deleted = await tx.oAuthAccount.deleteMany({
        where: { userId, provider: 'github' },
      });

      if (deleted.count === 0) {
        throw new NotFoundError('No linked GitHub account found.');
      }

      await tx.activity.create({
        data: {
          userId,
          type: 'PROFILE_UPDATED',
          entityType: 'OAuthAccount',
          entityId: 'github',
          metadata: { action: 'github_unlinked' },
        },
      });

      return (await tx.user.findUnique({
        where: { id: userId },
        include: this.userInclude,
      }))!;
    });
  }

  async listUserActivities(userId: string, limit = 20) {
    const rows = await this.client().activity.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      entityType: r.entityType,
      entityId: r.entityId,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
