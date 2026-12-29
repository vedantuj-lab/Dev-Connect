import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  DeveloperConnectionState,
  DeveloperDirectoryCard,
  DeveloperDirectoryFacets,
  DeveloperDirectoryResponse,
  DeveloperRecommendation,
  DiscoverySortOption,
  PaginationMetadata,
  PersistedNotificationRecord,
} from '../../../shared/src/types.ts';
import {
  evaluateDeveloperRecommendation,
  slugifySkill,
} from '../../../shared/src/validation.ts';
import { ConflictError, ForbiddenError, NotFoundError } from './authRepository.ts';
import { mapNotificationRow } from './notificationRepository.ts';

export interface DeveloperDiscoveryFilter {
  q?: string;
  skill?: string;
  location?: string;
  interest?: string;
  openToWork?: boolean;
  sort?: DiscoverySortOption;
  page: number;
  limit: number;
  viewerUserId?: string;
}

export interface DiscoveryRepository {
  isReady(): boolean;
  searchDevelopers(filter: DeveloperDiscoveryFilter): Promise<DeveloperDirectoryResponse>;
  getRecommendations(viewerUserId: string, limit?: number): Promise<DeveloperRecommendation[]>;
  sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<{
    connectionId: string;
    status: DeveloperConnectionState;
    notification?: PersistedNotificationRecord;
  }>;
}

interface HydratedProfileRow {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  location: string | null;
  avatarUrl: string | null;
  openToWork: boolean;
  interests: string[];
  endorsementCount: number;
  createdAt: Date;
  updatedAt: Date;
  user: {
    userSkills: Array<{
      endorsementCount: number;
      skill: { name: string; slug: string };
    }>;
    projects: Array<{
      id: string;
      title: string;
      slug: string;
      summary: string;
      techStack: string[];
      featured: boolean;
    }>;
  };
}

function mapConnectionState(
  viewerUserId: string | undefined,
  targetUserId: string,
  connections: Array<{
    requesterId: string;
    recipientId: string;
    status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  }>,
): DeveloperConnectionState {
  if (!viewerUserId) return 'NONE';
  if (viewerUserId === targetUserId) return 'SELF';

  const rel = connections.find(
    (c) =>
      (c.requesterId === viewerUserId && c.recipientId === targetUserId) ||
      (c.requesterId === targetUserId && c.recipientId === viewerUserId),
  );
  if (!rel) return 'NONE';
  if (rel.status === 'ACCEPTED') return 'ACCEPTED';
  if (rel.status === 'DECLINED') return 'DECLINED';
  return rel.requesterId === viewerUserId ? 'PENDING_SENT' : 'PENDING_RECEIVED';
}

function toDirectoryCard(
  row: HydratedProfileRow,
  connectionState: DeveloperConnectionState,
): DeveloperDirectoryCard {
  const proj = row.user.projects[0] ?? null;
  return {
    userId: row.userId,
    username: row.username,
    displayName: row.displayName,
    headline: row.headline,
    location: row.location,
    avatarUrl: row.avatarUrl,
    openToWork: row.openToWork,
    topSkills: row.user.userSkills.map((us) => us.skill.name).slice(0, 5),
    interests: row.interests,
    featuredProject: proj
      ? {
          id: proj.id,
          title: proj.title,
          slug: proj.slug,
          summary: proj.summary,
          techStack: proj.techStack,
          featured: proj.featured,
        }
      : null,
    connectionState,
    joinedAt: row.createdAt.toISOString(),
  };
}

function computeRelevanceScore(
  row: HydratedProfileRow,
  qLower: string,
  viewerSkillsLower: Set<string>,
  viewerInterestsLower: Set<string>,
): number {
  let score = row.endorsementCount * 2 + (row.openToWork ? 4 : 0);
  if (row.user.projects[0]?.featured) score += 6;
  if (row.avatarUrl) score += 3;

  if (qLower) {
    const name = row.displayName.toLowerCase();
    const uname = row.username.toLowerCase();
    const loc = (row.location || '').toLowerCase();
    const headline = (row.headline || '').toLowerCase();

    if (uname === qLower || name === qLower) score += 100;
    else if (name.startsWith(qLower) || uname.startsWith(qLower)) score += 65;
    else if (name.includes(qLower) || uname.includes(qLower)) score += 40;

    if (row.user.userSkills.some((us) => us.skill.name.toLowerCase() === qLower)) score += 55;
    else if (row.user.userSkills.some((us) => us.skill.name.toLowerCase().includes(qLower))) {
      score += 32;
    }

    if (row.interests.some((i) => i.toLowerCase() === qLower)) score += 40;
    else if (row.interests.some((i) => i.toLowerCase().includes(qLower))) score += 24;

    if (loc.includes(qLower)) score += 22;
    if (headline.includes(qLower)) score += 16;
  }

  for (const us of row.user.userSkills) {
    if (viewerSkillsLower.has(us.skill.name.toLowerCase())) score += 8;
  }
  for (const interest of row.interests) {
    if (viewerInterestsLower.has(interest.toLowerCase())) score += 6;
  }

  return score;
}

export class PrismaDiscoveryRepository implements DiscoveryRepository {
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

  private async getPublicFacets(db: PrismaClient): Promise<{
    facets: DeveloperDirectoryFacets;
    allInterests: string[];
  }> {
    const [skillRows, profileMetaRows] = await Promise.all([
      db.skill.findMany({
        where: {
          userSkills: {
            some: {
              user: {
                profile: { visibility: 'PUBLIC' },
              },
            },
          },
        },
        select: { name: true },
        orderBy: { name: 'asc' },
        take: 40,
      }),
      db.profile.findMany({
        where: { visibility: 'PUBLIC' },
        select: { location: true, interests: true },
        take: 250,
      }),
    ]);

    const locationSet = new Set<string>();
    const interestSet = new Set<string>();
    for (const row of profileMetaRows) {
      if (row.location?.trim()) locationSet.add(row.location.trim());
      for (const interest of row.interests) {
        if (interest.trim()) interestSet.add(interest.trim());
      }
    }

    const allInterests = Array.from(interestSet).sort((a, b) => a.localeCompare(b));
    return {
      facets: {
        skills: skillRows.map((s) => s.name),
        locations: Array.from(locationSet).sort((a, b) => a.localeCompare(b)).slice(0, 30),
        interests: allInterests.slice(0, 30),
      },
      allInterests,
    };
  }

  async searchDevelopers(filter: DeveloperDiscoveryFilter): Promise<DeveloperDirectoryResponse> {
    const db = this.client();
    const sort: DiscoverySortOption = filter.sort ?? 'relevance';
    const page = Math.max(1, filter.page);
    const limit = Math.min(24, Math.max(1, filter.limit));
    const q = filter.q?.trim() ?? '';
    const qLower = q.toLowerCase();
    const skillFilter = filter.skill?.trim() ?? '';
    const locationFilter = filter.location?.trim() ?? '';
    const interestFilter = filter.interest?.trim() ?? '';

    const prefetchedViewerPromise =
      filter.viewerUserId && sort === 'relevance'
        ? db.profile.findUnique({
            where: { userId: filter.viewerUserId },
            select: {
              interests: true,
              user: {
                select: {
                  userSkills: { select: { skill: { select: { name: true } } } },
                },
              },
            },
          })
        : Promise.resolve(null);

    const [{ facets, allInterests }, prefetchedViewerProfile] = await Promise.all([
      this.getPublicFacets(db),
      prefetchedViewerPromise,
    ]);

    const conditions: Prisma.ProfileWhereInput[] = [{ visibility: 'PUBLIC' }];

    if (filter.openToWork === true) {
      conditions.push({ openToWork: true });
    }

    if (skillFilter) {
      conditions.push({
        user: {
          userSkills: {
            some: {
              skill: {
                OR: [
                  { slug: slugifySkill(skillFilter) },
                  { name: { equals: skillFilter, mode: 'insensitive' } },
                ],
              },
            },
          },
        },
      });
    }

    if (locationFilter) {
      conditions.push({
        location: { contains: locationFilter, mode: 'insensitive' },
      });
    }

    if (interestFilter) {
      const targetLower = interestFilter.toLowerCase();
      const matchingInterests = allInterests.filter((item) =>
        item.toLowerCase().includes(targetLower),
      );
      if (matchingInterests.length === 0) {
        conditions.push({ interests: { has: '__no_matching_interest__' } });
      } else {
        conditions.push({ interests: { hasSome: matchingInterests } });
      }
    }

    if (q) {
      const matchingQInterests = allInterests.filter((item) =>
        item.toLowerCase().includes(qLower),
      );
      const qOr: Prisma.ProfileWhereInput[] = [
        { displayName: { contains: q, mode: 'insensitive' } },
        { username: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { headline: { contains: q, mode: 'insensitive' } },
        {
          user: {
            userSkills: {
              some: {
                skill: {
                  name: { contains: q, mode: 'insensitive' },
                },
              },
            },
          },
        },
      ];
      if (matchingQInterests.length > 0) {
        qOr.push({ interests: { hasSome: matchingQInterests } });
      }
      conditions.push({ OR: qOr });
    }

    const where: Prisma.ProfileWhereInput = { AND: conditions };

    const profileInclude = {
      user: {
        select: {
          userSkills: {
            include: { skill: { select: { name: true, slug: true } } },
            orderBy: [{ endorsementCount: 'desc' as const }, { createdAt: 'asc' as const }],
            take: 5,
          },
          projects: {
            where: { visibility: 'PUBLIC' as const, status: 'PUBLISHED' as const },
            orderBy: [{ featured: 'desc' as const }, { updatedAt: 'desc' as const }],
            take: 1,
            select: {
              id: true,
              title: true,
              slug: true,
              summary: true,
              techStack: true,
              featured: true,
            },
          },
        },
      },
    };

    const totalItems = await db.profile.count({ where });
    const totalPages = Math.max(1, Math.ceil(totalItems / limit));
    const safePage = Math.min(page, totalPages);
    const skip = (safePage - 1) * limit;

    let selectedRows: HydratedProfileRow[];

    if (sort === 'recent' || sort === 'alphabetical' || (!q && !filter.viewerUserId)) {
      const orderBy: Prisma.ProfileOrderByWithRelationInput[] =
        sort === 'recent'
          ? [{ createdAt: 'desc' }, { id: 'asc' }]
          : sort === 'alphabetical'
            ? [{ displayName: 'asc' }, { username: 'asc' }]
            : [{ endorsementCount: 'desc' }, { openToWork: 'desc' }, { updatedAt: 'desc' }];

      selectedRows = (await db.profile.findMany({
        where,
        include: profileInclude,
        orderBy,
        skip,
        take: limit,
      })) as unknown as HydratedProfileRow[];
    } else {
      // Relevance ranking across filtered public candidates
      const candidateRows = (await db.profile.findMany({
        where,
        include: profileInclude,
        take: 250,
      })) as unknown as HydratedProfileRow[];

      let viewerSkillsLower = new Set<string>();
      let viewerInterestsLower = new Set<string>();
      if (prefetchedViewerProfile) {
        viewerSkillsLower = new Set(
          prefetchedViewerProfile.user.userSkills.map((us) => us.skill.name.toLowerCase()),
        );
        viewerInterestsLower = new Set(
          prefetchedViewerProfile.interests.map((i) => i.toLowerCase().trim()),
        );
      }

      const scored = candidateRows
        .map((row) => ({
          row,
          score: computeRelevanceScore(row, qLower, viewerSkillsLower, viewerInterestsLower),
        }))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return a.row.displayName.localeCompare(b.row.displayName);
        });

      selectedRows = scored.slice(skip, skip + limit).map((item) => item.row);
    }

    let viewerConnections: Array<{
      requesterId: string;
      recipientId: string;
      status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
    }> = [];
    if (filter.viewerUserId && selectedRows.length > 0) {
      const pageUserIds = selectedRows.map((r) => r.userId);
      viewerConnections = await db.connection.findMany({
        where: {
          OR: [
            { requesterId: filter.viewerUserId, recipientId: { in: pageUserIds } },
            { requesterId: { in: pageUserIds }, recipientId: filter.viewerUserId },
          ],
        },
        select: { requesterId: true, recipientId: true, status: true },
      });
    }

    const developers = selectedRows.map((row) =>
      toDirectoryCard(
        row,
        mapConnectionState(filter.viewerUserId, row.userId, viewerConnections),
      ),
    );

    const pagination: PaginationMetadata = {
      page: safePage,
      limit,
      totalItems,
      totalPages,
      hasNextPage: safePage < totalPages && totalItems > 0,
      hasPreviousPage: safePage > 1,
    };

    return {
      developers,
      pagination,
      facets,
      sort,
    };
  }

  async getRecommendations(
    viewerUserId: string,
    limit = 6,
    prefetchedViewer?: { interests: string[]; skills: string[] },
  ): Promise<DeveloperRecommendation[]> {
    const db = this.client();

    const [viewerProfile, viewerConnections] = await Promise.all([
      prefetchedViewer
        ? Promise.resolve({
            interests: prefetchedViewer.interests,
            user: {
              userSkills: prefetchedViewer.skills.map((name) => ({ skill: { name } })),
            },
          })
        : db.profile.findUnique({
            where: { userId: viewerUserId },
            select: {
              interests: true,
              user: {
                select: {
                  userSkills: {
                    include: { skill: { select: { name: true } } },
                  },
                },
              },
            },
          }),
      db.connection.findMany({
        where: {
          OR: [{ requesterId: viewerUserId }, { recipientId: viewerUserId }],
        },
        select: {
          requesterId: true,
          recipientId: true,
          status: true,
        },
      }),
    ]);

    if (!viewerProfile) return [];

    // Exclude current user AND all existing connections (ACCEPTED, PENDING, or DECLINED)
    const excludedIds = new Set<string>([viewerUserId]);
    const viewerAcceptedPeerIds = new Set<string>();
    for (const c of viewerConnections) {
      const peerId = c.requesterId === viewerUserId ? c.recipientId : c.requesterId;
      excludedIds.add(peerId);
      if (c.status === 'ACCEPTED') {
        viewerAcceptedPeerIds.add(peerId);
      }
    }

    const candidateRows = await db.profile.findMany({
      where: {
        visibility: 'PUBLIC',
        userId: { notIn: Array.from(excludedIds) },
      },
      include: {
        user: {
          select: {
            userSkills: {
              include: { skill: { select: { name: true, slug: true } } },
              orderBy: [{ endorsementCount: 'desc' }, { createdAt: 'asc' }],
              take: 8,
            },
            projects: {
              where: { visibility: 'PUBLIC', status: 'PUBLISHED' },
              orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
              take: 1,
              select: {
                id: true,
                title: true,
                slug: true,
                summary: true,
                techStack: true,
                featured: true,
              },
            },
            sentConnections: {
              where: { status: 'ACCEPTED' },
              select: {
                recipientId: true,
                recipient: { select: { profile: { select: { displayName: true } } } },
              },
            },
            receivedConnections: {
              where: { status: 'ACCEPTED' },
              select: {
                requesterId: true,
                requester: { select: { profile: { select: { displayName: true } } } },
              },
            },
          },
        },
      },
      take: 120,
    });

    const viewerSkills = viewerProfile.user.userSkills.map((us) => us.skill.name);
    const viewerInterests = viewerProfile.interests;

    const recommendations: DeveloperRecommendation[] = [];

    for (const row of candidateRows) {
      const candidateSkills = row.user.userSkills.map((us) => us.skill.name);
      const candidateAcceptedPeers = [
        ...row.user.sentConnections.map((c) => ({
          userId: c.recipientId,
          displayName: c.recipient.profile?.displayName ?? 'Engineer',
        })),
        ...row.user.receivedConnections.map((c) => ({
          userId: c.requesterId,
          displayName: c.requester.profile?.displayName ?? 'Engineer',
        })),
      ];

      const evaluation = evaluateDeveloperRecommendation({
        viewerSkills,
        viewerInterests,
        viewerAcceptedPeerIds,
        candidateSkills,
        candidateInterests: row.interests,
        candidateAcceptedPeers,
      });

      if (evaluation.score > 0 && evaluation.reasons.length > 0) {
        recommendations.push({
          developer: toDirectoryCard(row as unknown as HydratedProfileRow, 'NONE'),
          score: evaluation.score,
          reasons: evaluation.reasons,
          summary: evaluation.summary,
        });
      }
    }

    return recommendations
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.developer.displayName.localeCompare(b.developer.displayName);
      })
      .slice(0, Math.min(12, Math.max(1, limit)));
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<{
    connectionId: string;
    status: DeveloperConnectionState;
    notification?: PersistedNotificationRecord;
  }> {
    const db = this.client();
    if (requesterId === recipientId) {
      throw new ConflictError('You cannot connect with your own profile.');
    }

    const recipientProfile = await db.profile.findUnique({
      where: { userId: recipientId },
      select: { visibility: true, displayName: true },
    });
    if (!recipientProfile) {
      throw new NotFoundError('Developer profile not found.');
    }
    if (recipientProfile.visibility === 'PRIVATE') {
      throw new ForbiddenError('Cannot send a connection request to a private profile.');
    }

    const existing = await db.connection.findFirst({
      where: {
        OR: [
          { requesterId, recipientId },
          { requesterId: recipientId, recipientId: requesterId },
        ],
      },
    });

    if (existing) {
      if (existing.status === 'ACCEPTED') {
        throw new ConflictError('You are already connected with this developer.');
      }
      if (existing.status === 'PENDING') {
        throw new ConflictError('A connection request is already pending with this developer.');
      }
      throw new ForbiddenError('Cannot send a connection request for a previously declined connection.');
    }

    const requesterProfile = await db.profile.findUnique({
      where: { userId: requesterId },
      select: { username: true, displayName: true, avatarUrl: true },
    });

    const { conn, createdNotification } = await db.$transaction(async (tx) => {
      const conn = await tx.connection.create({
        data: {
          requesterId,
          recipientId,
          status: 'PENDING',
        },
      });

      const notificationRow = await tx.notification.create({
        data: {
          recipientId,
          actorId: requesterId,
          type: 'CONNECTION_REQUEST',
          message: `${requesterProfile?.displayName || 'A developer'} sent you a connection request.`,
        },
      });

      return {
        conn,
        createdNotification: mapNotificationRow({
          ...notificationRow,
          actor: { profile: requesterProfile ?? null },
        }),
      };
    });

    return {
      connectionId: conn.id,
      status: 'PENDING_SENT',
      notification: createdNotification,
    };
  }
}
