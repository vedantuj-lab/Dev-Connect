import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  FullDeveloperProfile,
  PortfolioProjectRecord,
  ProjectStatus,
  UserSkillSummary,
} from '../../../shared/src/types.ts';
import {
  calculateProfileCompletion,
  slugifySkill,
  slugifyTitle,
} from '../../../shared/src/validation.ts';
import { ConflictError, ForbiddenError, NotFoundError } from './authRepository.ts';

export interface ProfileUpdateInput {
  username: string;
  displayName: string;
  headline: string;
  bio: string;
  location: string;
  interests: string[];
  githubHandle: string;
  githubUrl: string;
  linkedinUrl: string;
  websiteUrl: string;
  openToWork: boolean;
  visibility: 'PUBLIC' | 'PRIVATE';
}

export interface ProjectUpsertInput {
  title: string;
  summary: string;
  description: string;
  repositoryUrl: string;
  liveUrl: string;
  imageUrl?: string;
  imagePublicId?: string;
  techStack: string[];
  status: ProjectStatus;
  visibility: 'PUBLIC' | 'PRIVATE';
  featured: boolean;
}

export interface ProjectListFilter {
  tech?: string;
  featuredOnly?: boolean;
  ownerId?: string;
  status?: ProjectStatus;
  viewerUserId?: string;
}

export interface GitHubImportRepoInput {
  githubRepoId: string;
  name: string;
  description?: string | null;
  htmlUrl: string;
  homepage?: string | null;
  topics?: string[];
  language?: string | null;
}

export interface PortfolioRepository {
  isReady(): boolean;
  getFullProfile(
    identifier: string,
    viewerUserId?: string,
  ): Promise<FullDeveloperProfile | null>;
  updateOwnProfile(userId: string, input: ProfileUpdateInput): Promise<FullDeveloperProfile>;
  updateOwnAvatar(
    userId: string,
    asset: { avatarUrl: string; avatarPublicId: string },
  ): Promise<FullDeveloperProfile>;
  addUserSkill(
    userId: string,
    input: { name: string; category?: string; proficiency?: number },
  ): Promise<UserSkillSummary[]>;
  removeUserSkill(userId: string, skillIdOrSlug: string): Promise<UserSkillSummary[]>;

  listProjects(filter: ProjectListFilter): Promise<PortfolioProjectRecord[]>;
  getProjectById(projectId: string, viewerUserId?: string): Promise<PortfolioProjectRecord | null>;
  createProject(ownerId: string, input: ProjectUpsertInput): Promise<PortfolioProjectRecord>;
  updateProject(
    projectId: string,
    actorUserId: string,
    input: ProjectUpsertInput,
  ): Promise<PortfolioProjectRecord>;
  setProjectFeatured(
    projectId: string,
    actorUserId: string,
    featured: boolean,
  ): Promise<PortfolioProjectRecord>;
  updateProjectImage(
    projectId: string,
    actorUserId: string,
    asset: { imageUrl: string; imagePublicId: string },
  ): Promise<PortfolioProjectRecord>;
  deleteProject(projectId: string, actorUserId: string): Promise<void>;
  importGitHubRepository(
    ownerId: string,
    repo: GitHubImportRepoInput,
  ): Promise<PortfolioProjectRecord>;
  getUserGitHubContext(
    userId: string,
  ): Promise<{ accessToken: string | null; githubHandle: string | null }>;
}

function mapProjectRow(row: {
  id: string;
  ownerId: string;
  title: string;
  slug: string;
  summary: string;
  description: string | null;
  repositoryUrl: string | null;
  liveUrl: string | null;
  imageUrl: string | null;
  imagePublicId: string | null;
  techStack: string[];
  status: ProjectStatus;
  visibility: 'PUBLIC' | 'PRIVATE';
  featured: boolean;
  githubRepoId: string | null;
  createdAt: Date;
  updatedAt: Date;
  owner: {
    profile: {
      username: string;
      displayName: string;
    } | null;
  };
}): PortfolioProjectRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    ownerUsername: row.owner.profile?.username ?? 'developer',
    ownerDisplayName: row.owner.profile?.displayName ?? 'Developer',
    title: row.title,
    slug: row.slug,
    summary: row.summary,
    description: row.description,
    repositoryUrl: row.repositoryUrl,
    liveUrl: row.liveUrl,
    imageUrl: row.imageUrl,
    imagePublicId: row.imagePublicId,
    techStack: row.techStack,
    status: row.status,
    visibility: row.visibility,
    featured: row.featured,
    githubRepoId: row.githubRepoId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaPortfolioRepository implements PortfolioRepository {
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

  private async ensureUniqueProjectSlug(
    tx: Prisma.TransactionClient,
    ownerId: string,
    title: string,
    excludeProjectId?: string,
  ): Promise<string> {
    const base = slugifyTitle(title);
    let candidate = base;
    let attempt = 1;
    while (attempt <= 25) {
      const clash = await tx.project.findFirst({
        where: {
          ownerId,
          slug: candidate,
          ...(excludeProjectId ? { id: { not: excludeProjectId } } : {}),
        },
        select: { id: true },
      });
      if (!clash) return candidate;
      attempt += 1;
      candidate = `${base.slice(0, 100)}-${attempt}`;
    }
    return `${base.slice(0, 90)}-${Date.now()}`;
  }

  async getFullProfile(
    identifier: string,
    viewerUserId?: string,
  ): Promise<FullDeveloperProfile | null> {
    const db = this.client();
    const user = await db.user.findFirst({
      where: {
        OR: [{ id: identifier }, { profile: { username: identifier.toLowerCase().trim() } }],
      },
      include: {
        profile: true,
        userSkills: {
          include: { skill: true },
          orderBy: { createdAt: 'asc' },
        },
        projects: {
          orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
          include: {
            owner: {
              select: {
                profile: { select: { username: true, displayName: true } },
              },
            },
          },
        },
        blogPosts: {
          where: { status: 'PUBLISHED' },
          orderBy: { publishedAt: 'desc' },
          include: { tags: true },
        },
        sentConnections: {
          where: { status: 'ACCEPTED' },
          include: { recipient: { include: { profile: true } } },
        },
        receivedConnections: {
          where: { status: 'ACCEPTED' },
          include: { requester: { include: { profile: true } } },
        },
        receivedEndorsements: {
          orderBy: { createdAt: 'desc' },
          include: {
            endorser: { include: { profile: true } },
            skill: true,
          },
        },
      },
    });

    if (!user || !user.profile) return null;

    const isOwner = Boolean(viewerUserId && viewerUserId === user.id);
    if (user.profile.visibility === 'PRIVATE' && !isOwner) {
      throw new ForbiddenError('This developer profile is set to private.');
    }

    const skills: UserSkillSummary[] = user.userSkills.map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      proficiency: us.proficiency,
      endorsementCount: us.endorsementCount,
    }));

    const visibleProjects = user.projects
      .filter((p) => isOwner || (p.visibility === 'PUBLIC' && p.status === 'PUBLISHED'))
      .map(mapProjectRow);

    const featuredProjects = visibleProjects.filter((p) => p.featured);

    const publishedArticles = user.blogPosts.map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt,
      readingTimeMinutes: post.readingTimeMinutes,
      tags: post.tags.map((t) => t.name),
      publishedAt: post.publishedAt?.toISOString() ?? null,
    }));

    const connections = [
      ...user.sentConnections.map((c) => ({
        id: c.id,
        userId: c.recipient.id,
        username: c.recipient.profile?.username ?? 'developer',
        displayName: c.recipient.profile?.displayName ?? 'Developer',
        headline: c.recipient.profile?.headline ?? null,
        avatarUrl: c.recipient.profile?.avatarUrl ?? null,
      })),
      ...user.receivedConnections.map((c) => ({
        id: c.id,
        userId: c.requester.id,
        username: c.requester.profile?.username ?? 'developer',
        displayName: c.requester.profile?.displayName ?? 'Developer',
        headline: c.requester.profile?.headline ?? null,
        avatarUrl: c.requester.profile?.avatarUrl ?? null,
      })),
    ];

    const endorsements = user.receivedEndorsements.map((e) => ({
      id: e.id,
      endorserId: e.endorserId,
      endorserUsername: e.endorser.profile?.username ?? 'developer',
      endorserDisplayName: e.endorser.profile?.displayName ?? 'Developer',
      skillId: e.skillId,
      skillName: e.skill.name,
      note: e.note,
      createdAt: e.createdAt.toISOString(),
    }));

    let connectionState: FullDeveloperProfile['connectionState'] = isOwner ? 'SELF' : 'NONE';
    let connectionId: string | null = null;
    let mutualConnections: FullDeveloperProfile['mutualConnections'] = [];

    if (viewerUserId && !isOwner) {
      const [directConn, viewerConns] = await Promise.all([
        db.connection.findFirst({
          where: {
            OR: [
              { requesterId: viewerUserId, recipientId: user.id },
              { requesterId: user.id, recipientId: viewerUserId },
            ],
          },
          select: { id: true, requesterId: true, recipientId: true, status: true },
        }),
        db.connection.findMany({
          where: {
            status: 'ACCEPTED',
            OR: [{ requesterId: viewerUserId }, { recipientId: viewerUserId }],
          },
          select: { requesterId: true, recipientId: true },
        }),
      ]);

      if (directConn) {
        connectionId = directConn.id;
        if (directConn.status === 'ACCEPTED') connectionState = 'ACCEPTED';
        else if (directConn.status === 'DECLINED') connectionState = 'DECLINED';
        else {
          connectionState =
            directConn.requesterId === viewerUserId ? 'PENDING_SENT' : 'PENDING_RECEIVED';
        }
      }

      const viewerPeerIds = new Set(
        viewerConns.map((c) => (c.requesterId === viewerUserId ? c.recipientId : c.requesterId)),
      );
      mutualConnections = connections.filter((c) => viewerPeerIds.has(c.userId));
    }

    const p = user.profile;
    return {
      id: p.id,
      userId: user.id,
      username: p.username,
      displayName: p.displayName,
      headline: p.headline,
      bio: p.bio,
      location: p.location,
      interests: p.interests,
      githubHandle: p.githubHandle,
      githubUrl: p.githubUrl ?? (p.githubHandle ? `https://github.com/${p.githubHandle}` : null),
      linkedinUrl: p.linkedinUrl,
      websiteUrl: p.websiteUrl,
      avatarUrl: p.avatarUrl,
      avatarPublicId: p.avatarPublicId,
      openToWork: p.openToWork,
      visibility: p.visibility,
      skills,
      featuredProjects,
      projects: visibleProjects,
      publishedArticles,
      connections,
      endorsements,
      connectionState,
      connectionId,
      mutualConnections,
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
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async updateOwnProfile(userId: string, input: ProfileUpdateInput): Promise<FullDeveloperProfile> {
    const db = this.client();
    const normalizedUsername = input.username.toLowerCase().trim();

    try {
      await db.$transaction(async (tx) => {
        await tx.profile.update({
          where: { userId },
          data: {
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
          },
        });

        await tx.activity.create({
          data: {
            userId,
            type: 'PROFILE_UPDATED',
            entityType: 'Profile',
            entityId: userId,
          },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('That username is already taken by another developer.');
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new NotFoundError('Developer profile not found.');
      }
      throw err;
    }

    const updated = await this.getFullProfile(userId, userId);
    if (!updated) throw new NotFoundError('Developer profile not found.');
    return updated;
  }

  async updateOwnAvatar(
    userId: string,
    asset: { avatarUrl: string; avatarPublicId: string },
  ): Promise<FullDeveloperProfile> {
    const db = this.client();
    await db.profile.update({
      where: { userId },
      data: {
        avatarUrl: asset.avatarUrl,
        avatarPublicId: asset.avatarPublicId,
      },
    });
    const updated = await this.getFullProfile(userId, userId);
    if (!updated) throw new NotFoundError('Developer profile not found.');
    return updated;
  }

  async addUserSkill(
    userId: string,
    input: { name: string; category?: string; proficiency?: number },
  ): Promise<UserSkillSummary[]> {
    const db = this.client();
    const cleanName = input.name.trim();
    const slug = slugifySkill(cleanName);

    await db.$transaction(async (tx) => {
      const existingCount = await tx.userSkill.count({ where: { userId } });
      if (existingCount >= 15) {
        throw new ConflictError('Maximum of 15 profile skills reached.');
      }

      const skill = await tx.skill.upsert({
        where: { slug },
        update: {},
        create: {
          name: cleanName,
          slug,
          category: input.category?.trim() || null,
        },
      });

      const alreadyLinked = await tx.userSkill.findUnique({
        where: { userId_skillId: { userId, skillId: skill.id } },
      });
      if (alreadyLinked) {
        throw new ConflictError(`Skill "${skill.name}" is already on your profile.`);
      }

      await tx.userSkill.create({
        data: {
          userId,
          skillId: skill.id,
          proficiency: input.proficiency ?? 4,
        },
      });
    });

    const rows = await db.userSkill.findMany({
      where: { userId },
      include: { skill: true },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      proficiency: us.proficiency,
      endorsementCount: us.endorsementCount,
    }));
  }

  async removeUserSkill(userId: string, skillIdOrSlug: string): Promise<UserSkillSummary[]> {
    const db = this.client();
    const target = await db.userSkill.findFirst({
      where: {
        userId,
        OR: [{ id: skillIdOrSlug }, { skillId: skillIdOrSlug }, { skill: { slug: skillIdOrSlug } }],
      },
    });
    if (!target) {
      throw new NotFoundError('Skill not found on your profile.');
    }

    await db.userSkill.delete({ where: { id: target.id } });

    const rows = await db.userSkill.findMany({
      where: { userId },
      include: { skill: true },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((us) => ({
      id: us.id,
      skillId: us.skillId,
      name: us.skill.name,
      slug: us.skill.slug,
      category: us.skill.category,
      proficiency: us.proficiency,
      endorsementCount: us.endorsementCount,
    }));
  }

  async listProjects(filter: ProjectListFilter): Promise<PortfolioProjectRecord[]> {
    const db = this.client();
    const viewer = filter.viewerUserId;
    const viewingOwnOnly = Boolean(viewer && filter.ownerId && filter.ownerId === viewer);

    const rows = await db.project.findMany({
      where: {
        ...(filter.ownerId ? { ownerId: filter.ownerId } : {}),
        ...(filter.featuredOnly ? { featured: true } : {}),
        ...(filter.status && viewingOwnOnly ? { status: filter.status } : {}),
        ...(!viewingOwnOnly
          ? viewer
            ? {
                OR: [
                  { ownerId: viewer },
                  { visibility: 'PUBLIC', status: 'PUBLISHED' },
                ],
              }
            : { visibility: 'PUBLIC', status: 'PUBLISHED' }
          : {}),
      },
      include: {
        owner: {
          select: {
            profile: { select: { username: true, displayName: true } },
          },
        },
      },
      orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
    });

    let mapped = rows.map(mapProjectRow);
    if (filter.tech?.trim()) {
      const targetTech = filter.tech.trim().toLowerCase();
      mapped = mapped.filter((p) =>
        p.techStack.some((t) => t.toLowerCase().includes(targetTech)),
      );
    }
    return mapped;
  }

  async getProjectById(
    projectId: string,
    viewerUserId?: string,
  ): Promise<PortfolioProjectRecord | null> {
    const db = this.client();
    const row = await db.project.findUnique({
      where: { id: projectId },
      include: {
        owner: {
          select: {
            profile: { select: { username: true, displayName: true } },
          },
        },
      },
    });
    if (!row) return null;

    const isOwner = Boolean(viewerUserId && viewerUserId === row.ownerId);
    if (!isOwner && (row.visibility === 'PRIVATE' || row.status !== 'PUBLISHED')) {
      throw new ForbiddenError('You do not have permission to view this private or draft project.');
    }
    return mapProjectRow(row);
  }

  async createProject(ownerId: string, input: ProjectUpsertInput): Promise<PortfolioProjectRecord> {
    const db = this.client();
    const created = await db.$transaction(async (tx) => {
      const slug = await this.ensureUniqueProjectSlug(tx, ownerId, input.title);
      const proj = await tx.project.create({
        data: {
          ownerId,
          title: input.title.trim(),
          slug,
          summary: input.summary.trim(),
          description: input.description.trim() || null,
          repositoryUrl: input.repositoryUrl.trim() || null,
          liveUrl: input.liveUrl.trim() || null,
          imageUrl: input.imageUrl?.trim() || null,
          imagePublicId: input.imagePublicId?.trim() || null,
          techStack: input.techStack.map((t) => t.trim()).filter(Boolean),
          status: input.status,
          visibility: input.visibility,
          featured: input.featured,
        },
        include: {
          owner: {
            select: {
              profile: { select: { username: true, displayName: true } },
            },
          },
        },
      });

      await tx.activity.create({
        data: {
          userId: ownerId,
          type: 'PROJECT_CREATED',
          entityType: 'Project',
          entityId: proj.id,
          metadata: { title: proj.title, status: proj.status },
        },
      });

      return proj;
    });

    return mapProjectRow(created);
  }

  async updateProject(
    projectId: string,
    actorUserId: string,
    input: ProjectUpsertInput,
  ): Promise<PortfolioProjectRecord> {
    const db = this.client();
    const existing = await db.project.findUnique({ where: { id: projectId } });
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only edit projects that you own.');
    }

    const updated = await db.$transaction(async (tx) => {
      const slug =
        existing.title !== input.title.trim()
          ? await this.ensureUniqueProjectSlug(tx, actorUserId, input.title, projectId)
          : existing.slug;

      const row = await tx.project.update({
        where: { id: projectId },
        data: {
          title: input.title.trim(),
          slug,
          summary: input.summary.trim(),
          description: input.description.trim() || null,
          repositoryUrl: input.repositoryUrl.trim() || null,
          liveUrl: input.liveUrl.trim() || null,
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl.trim() || null } : {}),
          ...(input.imagePublicId !== undefined
            ? { imagePublicId: input.imagePublicId.trim() || null }
            : {}),
          techStack: input.techStack.map((t) => t.trim()).filter(Boolean),
          status: input.status,
          visibility: input.visibility,
          featured: input.featured,
        },
        include: {
          owner: {
            select: {
              profile: { select: { username: true, displayName: true } },
            },
          },
        },
      });

      await tx.activity.create({
        data: {
          userId: actorUserId,
          type: 'PROJECT_UPDATED',
          entityType: 'Project',
          entityId: row.id,
        },
      });
      return row;
    });

    return mapProjectRow(updated);
  }

  async setProjectFeatured(
    projectId: string,
    actorUserId: string,
    featured: boolean,
  ): Promise<PortfolioProjectRecord> {
    const db = this.client();
    const existing = await db.project.findUnique({ where: { id: projectId } });
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only feature or unfeature projects that you own.');
    }

    const updated = await db.project.update({
      where: { id: projectId },
      data: { featured },
      include: {
        owner: {
          select: {
            profile: { select: { username: true, displayName: true } },
          },
        },
      },
    });
    return mapProjectRow(updated);
  }

  async updateProjectImage(
    projectId: string,
    actorUserId: string,
    asset: { imageUrl: string; imagePublicId: string },
  ): Promise<PortfolioProjectRecord> {
    const db = this.client();
    const existing = await db.project.findUnique({ where: { id: projectId } });
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only upload images to projects that you own.');
    }

    const updated = await db.project.update({
      where: { id: projectId },
      data: {
        imageUrl: asset.imageUrl,
        imagePublicId: asset.imagePublicId,
      },
      include: {
        owner: {
          select: {
            profile: { select: { username: true, displayName: true } },
          },
        },
      },
    });
    return mapProjectRow(updated);
  }

  async deleteProject(projectId: string, actorUserId: string): Promise<void> {
    const db = this.client();
    const existing = await db.project.findUnique({ where: { id: projectId } });
    if (!existing) throw new NotFoundError('Project not found.');
    if (existing.ownerId !== actorUserId) {
      throw new ForbiddenError('You can only delete projects that you own.');
    }

    await db.$transaction(async (tx) => {
      await tx.project.delete({ where: { id: projectId } });
      await tx.activity.create({
        data: {
          userId: actorUserId,
          type: 'PROJECT_DELETED',
          entityType: 'Project',
          entityId: projectId,
          metadata: { title: existing.title },
        },
      });
    });
  }

  async importGitHubRepository(
    ownerId: string,
    repo: GitHubImportRepoInput,
  ): Promise<PortfolioProjectRecord> {
    const db = this.client();

    const existing = await db.project.findUnique({
      where: { ownerId_githubRepoId: { ownerId, githubRepoId: repo.githubRepoId } },
    });
    if (existing) {
      throw new ConflictError(`GitHub repository "${repo.name}" has already been imported.`);
    }

    const stack = Array.from(
      new Set([
        ...(repo.language ? [repo.language.trim()] : []),
        ...(repo.topics ?? []).map((t) => t.trim()).filter(Boolean),
      ]),
    ).slice(0, 12);

    const summary =
      repo.description && repo.description.trim().length >= 10
        ? repo.description.trim().slice(0, 500)
        : `Imported from GitHub repository ${repo.name}. Add technical architecture notes before publishing.`;

    const created = await db.$transaction(async (tx) => {
      const slug = await this.ensureUniqueProjectSlug(tx, ownerId, repo.name);
      const proj = await tx.project.create({
        data: {
          ownerId,
          title: repo.name.trim().slice(0, 100),
          slug,
          summary,
          description: repo.description?.trim() || null,
          repositoryUrl: repo.htmlUrl.trim(),
          liveUrl: repo.homepage?.trim() || null,
          techStack: stack.length > 0 ? stack : ['GitHub'],
          status: 'DRAFT', // Never automatically publish imported repositories
          visibility: 'PRIVATE',
          featured: false,
          githubRepoId: repo.githubRepoId,
        },
        include: {
          owner: {
            select: {
              profile: { select: { username: true, displayName: true } },
            },
          },
        },
      });

      await tx.activity.create({
        data: {
          userId: ownerId,
          type: 'PROJECT_IMPORTED',
          entityType: 'Project',
          entityId: proj.id,
          metadata: { githubRepoId: repo.githubRepoId, name: repo.name },
        },
      });

      return proj;
    });

    return mapProjectRow(created);
  }

  async getUserGitHubContext(
    userId: string,
  ): Promise<{ accessToken: string | null; githubHandle: string | null }> {
    const db = this.client();
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        profile: { select: { githubHandle: true } },
        oauthAccounts: {
          where: { provider: 'github' },
          select: { accessToken: true },
        },
      },
    });
    return {
      accessToken: user?.oauthAccounts[0]?.accessToken ?? null,
      githubHandle: user?.profile?.githubHandle ?? null,
    };
  }
}
