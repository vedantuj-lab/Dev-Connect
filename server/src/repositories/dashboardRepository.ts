import type { PrismaClient } from '@prisma/client';
import type {
  BlogPostRecord,
  DashboardActivityItem,
  DashboardRelevantArticle,
  DeveloperRecommendation,
  PersonalizedDashboardResponse,
  PortfolioProjectRecord,
} from '../../../shared/src/types.ts';
import { calculateProfileCompletion } from '../../../shared/src/validation.ts';
import { NotFoundError } from './authRepository.ts';
import { PrismaDiscoveryRepository } from './discoveryRepository.ts';

export interface DashboardRepository {
  isReady(): boolean;
  getDashboard(userId: string): Promise<PersonalizedDashboardResponse>;
}

function formatActivityEntry(row: {
  id: string;
  type: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: Date;
}): DashboardActivityItem {
  const meta =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};

  let summary = 'Updated workspace';
  let linkUrl = '/dashboard';

  switch (row.type) {
    case 'USER_REGISTERED':
      summary = 'Joined DevConnect Pro';
      linkUrl = '/profile';
      break;
    case 'PROFILE_UPDATED':
      summary = 'Updated developer profile details';
      linkUrl = '/profile';
      break;
    case 'PROJECT_CREATED':
      summary = meta['title'] ? `Published project "${String(meta['title'])}"` : 'Created a portfolio project';
      linkUrl = `/projects/${row.entityId}`;
      break;
    case 'PROJECT_UPDATED':
      summary = meta['title'] ? `Updated project "${String(meta['title'])}"` : 'Updated a portfolio project';
      linkUrl = `/projects/${row.entityId}`;
      break;
    case 'PROJECT_DELETED':
      summary = meta['title'] ? `Removed project "${String(meta['title'])}"` : 'Deleted a portfolio project';
      linkUrl = '/portfolio';
      break;
    case 'PROJECT_IMPORTED':
      summary = meta['title']
        ? `Imported GitHub repository "${String(meta['title'])}"`
        : 'Imported a GitHub repository draft';
      linkUrl = `/projects/${row.entityId}`;
      break;
    case 'BLOG_PUBLISHED':
      summary = meta['title'] ? `Published article "${String(meta['title'])}"` : 'Published a technical article';
      linkUrl = `/blogs/${row.entityId}`;
      break;
    case 'CONNECTION_ESTABLISHED':
      summary = 'Established a new developer connection';
      linkUrl = '/connections';
      break;
    case 'SKILL_ENDORSED':
      summary = meta['skillName']
        ? `Endorsed peer skill ${String(meta['skillName'])}`
        : 'Endorsed a developer skill';
      linkUrl = '/connections';
      break;
    case 'GITHUB_LINKED':
      summary = meta['login']
        ? `Linked GitHub account @${String(meta['login'])}`
        : 'Linked GitHub account';
      linkUrl = '/settings';
      break;
    default:
      summary = `${row.type.replace(/_/g, ' ').toLowerCase()}`;
  }

  return {
    id: row.id,
    type: row.type,
    entityType: row.entityType,
    entityId: row.entityId,
    summary,
    linkUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaDashboardRepository implements DashboardRepository {
  private readonly discoveryRepo: PrismaDiscoveryRepository;

  constructor(private readonly getClient: () => PrismaClient | null) {
    this.discoveryRepo = new PrismaDiscoveryRepository(getClient);
  }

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

  async getDashboard(userId: string): Promise<PersonalizedDashboardResponse> {
    const db = this.client();

    const user = await db.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        userSkills: {
          include: { skill: { select: { name: true, slug: true } } },
        },
      },
    });

    if (!user || !user.profile) {
      throw new NotFoundError('Developer account not found.');
    }

    const prefetchedViewer = {
      interests: user.profile.interests,
      skills: user.userSkills.map((us) => us.skill.name),
    };

    const [
      projectGroups,
      blogGroups,
      acceptedConnections,
      pendingIncomingConnections,
      receivedEndorsements,
      unreadNotifications,
      activityRows,
      recentProjectRows,
      recentOwnBlogRows,
      candidatePublishedBlogs,
      suggestedDevelopers,
    ] = await Promise.all([
      db.project.groupBy({
        by: ['status', 'featured'],
        where: { ownerId: userId },
        _count: { _all: true },
      }),
      db.blogPost.groupBy({
        by: ['status'],
        where: { authorId: userId },
        _count: { _all: true },
      }),
      db.connection.count({
        where: {
          status: 'ACCEPTED',
          OR: [{ requesterId: userId }, { recipientId: userId }],
        },
      }),
      db.connection.count({
        where: {
          status: 'PENDING',
          recipientId: userId,
        },
      }),
      db.endorsement.count({ where: { recipientId: userId } }),
      db.notification.count({ where: { recipientId: userId, read: false } }),
      db.activity.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      db.project.findMany({
        where: { ownerId: userId },
        orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
        take: 4,
      }),
      db.blogPost.findMany({
        where: { authorId: userId },
        include: { tags: { orderBy: { name: 'asc' } } },
        orderBy: { updatedAt: 'desc' },
        take: 4,
      }),
      db.blogPost.findMany({
        where: {
          status: 'PUBLISHED',
          authorId: { not: userId },
        },
        include: {
          tags: { orderBy: { name: 'asc' } },
          author: {
            select: {
              profile: {
                select: {
                  username: true,
                  displayName: true,
                },
              },
            },
          },
        },
        orderBy: { publishedAt: 'desc' },
        take: 24,
      }),
      this.discoveryRepo
        .getRecommendations(userId, 4, prefetchedViewer)
        .catch(() => [] as DeveloperRecommendation[]),
    ]);

    let totalProjects = 0;
    let publishedProjects = 0;
    let featuredProjects = 0;
    for (const grp of projectGroups) {
      totalProjects += grp._count._all;
      if (grp.status === 'PUBLISHED') publishedProjects += grp._count._all;
      if (grp.featured) featuredProjects += grp._count._all;
    }

    let publishedArticles = 0;
    let draftArticles = 0;
    for (const grp of blogGroups) {
      if (grp.status === 'PUBLISHED') publishedArticles += grp._count._all;
      else if (grp.status === 'DRAFT') draftArticles += grp._count._all;
    }

    const profile = user.profile;
    const profileCompletion = calculateProfileCompletion({
      headline: profile.headline,
      bio: profile.bio,
      location: profile.location,
      avatarUrl: profile.avatarUrl,
      githubUrl: profile.githubUrl,
      linkedinUrl: profile.linkedinUrl,
      websiteUrl: profile.websiteUrl,
      skillsCount: user.userSkills.length,
      interestsCount: profile.interests.length,
    });

    // Score real published articles by overlap with user's skills & technical interests
    const userKeywords = new Set<string>([
      ...user.userSkills.map((us) => us.skill.name.toLowerCase()),
      ...profile.interests.map((i) => i.toLowerCase().trim()).filter(Boolean),
    ]);

    const scoredArticles = candidatePublishedBlogs
      .map((post) => {
        const tagNames = post.tags.map((t) => t.name);
        const matchedTags = tagNames.filter((tag) => userKeywords.has(tag.toLowerCase()));
        let textMatches = 0;
        const lowerTitle = post.title.toLowerCase();
        const lowerExcerpt = post.excerpt.toLowerCase();
        for (const kw of userKeywords) {
          if (lowerTitle.includes(kw) || lowerExcerpt.includes(kw)) {
            textMatches += 1;
          }
        }
        const relevanceScore = matchedTags.length * 10 + textMatches * 3;
        return {
          article: {
            id: post.id,
            title: post.title,
            slug: post.slug,
            excerpt: post.excerpt,
            authorUsername: post.author.profile?.username ?? 'developer',
            authorDisplayName: post.author.profile?.displayName ?? 'Developer',
            tags: tagNames,
            matchedTags,
            readingTimeMinutes: post.readingTimeMinutes,
            publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
          } satisfies DashboardRelevantArticle,
          relevanceScore,
        };
      })
      .sort((a, b) => {
        if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
        return b.article.publishedAt.localeCompare(a.article.publishedAt);
      })
      .slice(0, 4)
      .map((item) => item.article);

    const recentProjects: PortfolioProjectRecord[] = recentProjectRows.map((p) => ({
      id: p.id,
      ownerId: p.ownerId,
      ownerUsername: profile.username,
      ownerDisplayName: profile.displayName,
      title: p.title,
      slug: p.slug,
      summary: p.summary,
      description: p.description,
      repositoryUrl: p.repositoryUrl,
      liveUrl: p.liveUrl,
      imageUrl: p.imageUrl,
      imagePublicId: p.imagePublicId,
      techStack: p.techStack,
      status: p.status,
      visibility: p.visibility,
      featured: p.featured,
      githubRepoId: p.githubRepoId,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    const recentArticles: BlogPostRecord[] = recentOwnBlogRows.map((b) => ({
      id: b.id,
      authorId: b.authorId,
      authorUsername: profile.username,
      authorDisplayName: profile.displayName,
      authorHeadline: profile.headline,
      authorAvatarUrl: profile.avatarUrl,
      title: b.title,
      slug: b.slug,
      summary: b.excerpt,
      content: b.content,
      tags: b.tags.map((t) => t.name),
      readingTimeMinutes: b.readingTimeMinutes,
      status: b.status,
      publishedAt: b.publishedAt ? b.publishedAt.toISOString() : null,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }));

    return {
      profileCompletion,
      stats: {
        totalProjects,
        publishedProjects,
        featuredProjects,
        publishedArticles,
        draftArticles,
        acceptedConnections,
        pendingIncomingConnections,
        receivedEndorsements,
        unreadNotifications,
      },
      recentActivity: activityRows.map(formatActivityEntry),
      suggestedDevelopers,
      relevantArticles: scoredArticles,
      recentProjects,
      recentArticles,
    };
  }
}
