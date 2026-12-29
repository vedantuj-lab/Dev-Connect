import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  ConnectionsOverviewResponse,
  EndorsementMutationResult,
  NetworkingConnectionItem,
  PersistedNotificationRecord,
  ProfileConnectionSummary,
} from '../../../shared/src/types.ts';
import { ConflictError, ForbiddenError, NotFoundError } from './authRepository.ts';
import { mapNotificationRow } from './notificationRepository.ts';

export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

export interface NetworkRepository {
  isReady(): boolean;
  listConnections(viewerUserId: string): Promise<ConnectionsOverviewResponse>;
  getMutualConnections(
    viewerUserId: string,
    targetUserId: string,
  ): Promise<ProfileConnectionSummary[]>;
  sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }>;
  acceptConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }>;
  rejectConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<{ id: string; status: 'DECLINED' }>;
  removeConnection(connectionId: string, actorUserId: string): Promise<void>;
  createEndorsement(
    endorserId: string,
    input: { recipientId: string; skillId: string; note?: string },
  ): Promise<EndorsementMutationResult & { notification?: PersistedNotificationRecord }>;
  removeEndorsement(
    endorsementId: string,
    actorUserId: string,
  ): Promise<{ id: string; recipientId: string; skillId: string; endorsementCount: number }>;
}

const connectionWithUsersInclude = {
  requester: {
    select: {
      id: true,
      profile: {
        select: {
          username: true,
          displayName: true,
          headline: true,
          location: true,
          avatarUrl: true,
        },
      },
      userSkills: {
        include: { skill: { select: { name: true } } },
        orderBy: { endorsementCount: 'desc' as const },
        take: 4,
      },
    },
  },
  recipient: {
    select: {
      id: true,
      profile: {
        select: {
          username: true,
          displayName: true,
          headline: true,
          location: true,
          avatarUrl: true,
        },
      },
      userSkills: {
        include: { skill: { select: { name: true } } },
        orderBy: { endorsementCount: 'desc' as const },
        take: 4,
      },
    },
  },
};

export class PrismaNetworkRepository implements NetworkRepository {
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

  private async hydrateMutualMap(
    db: PrismaClient,
    viewerUserId: string,
    peerUserIds: string[],
  ): Promise<Map<string, ProfileConnectionSummary[]>> {
    const result = new Map<string, ProfileConnectionSummary[]>();
    if (peerUserIds.length === 0) return result;

    const viewerAccepted = await db.connection.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: viewerUserId }, { recipientId: viewerUserId }],
      },
      select: {
        id: true,
        requesterId: true,
        recipientId: true,
        requester: {
          select: {
            id: true,
            profile: {
              select: { username: true, displayName: true, headline: true, avatarUrl: true },
            },
          },
        },
        recipient: {
          select: {
            id: true,
            profile: {
              select: { username: true, displayName: true, headline: true, avatarUrl: true },
            },
          },
        },
      },
    });

    const viewerPeerSummary = new Map<string, ProfileConnectionSummary>();
    for (const c of viewerAccepted) {
      const peer = c.requesterId === viewerUserId ? c.recipient : c.requester;
      if (!peer.profile) continue;
      viewerPeerSummary.set(peer.id, {
        id: c.id,
        userId: peer.id,
        username: peer.profile.username,
        displayName: peer.profile.displayName,
        headline: peer.profile.headline,
        avatarUrl: peer.profile.avatarUrl,
      });
    }

    const viewerPeerIdList = Array.from(viewerPeerSummary.keys());
    if (viewerPeerIdList.length === 0) return result;

    const peerEdges = await db.connection.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: { in: peerUserIds }, recipientId: { in: viewerPeerIdList } },
          { requesterId: { in: viewerPeerIdList }, recipientId: { in: peerUserIds } },
        ],
      },
      select: { requesterId: true, recipientId: true },
    });

    const peerSet = new Set(peerUserIds);
    for (const edge of peerEdges) {
      const targetPeer = peerSet.has(edge.requesterId) ? edge.requesterId : edge.recipientId;
      const mutualId = edge.requesterId === targetPeer ? edge.recipientId : edge.requesterId;
      const summary = viewerPeerSummary.get(mutualId);
      if (!summary || mutualId === targetPeer) continue;
      const existing = result.get(targetPeer) ?? [];
      if (!existing.some((item) => item.userId === summary.userId)) {
        existing.push(summary);
        result.set(targetPeer, existing);
      }
    }

    return result;
  }

  private mapConnectionRow(
    row: Prisma.ConnectionGetPayload<{ include: typeof connectionWithUsersInclude }>,
    viewerUserId: string,
    mutualMap: Map<string, ProfileConnectionSummary[]>,
  ): NetworkingConnectionItem {
    const isOutgoing = row.requesterId === viewerUserId;
    const peerUser = isOutgoing ? row.recipient : row.requester;
    const mutualConnections = mutualMap.get(peerUser.id) ?? [];

    return {
      id: row.id,
      requesterId: row.requesterId,
      recipientId: row.recipientId,
      status: row.status,
      direction: isOutgoing ? 'OUTGOING' : 'INCOMING',
      peer: {
        userId: peerUser.id,
        username: peerUser.profile?.username ?? 'developer',
        displayName: peerUser.profile?.displayName ?? 'Developer',
        headline: peerUser.profile?.headline ?? null,
        location: peerUser.profile?.location ?? null,
        avatarUrl: peerUser.profile?.avatarUrl ?? null,
        topSkills: peerUser.userSkills.map((us) => us.skill.name),
      },
      mutualConnections,
      mutualCount: mutualConnections.length,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listConnections(viewerUserId: string): Promise<ConnectionsOverviewResponse> {
    const db = this.client();
    const rows = await db.connection.findMany({
      where: {
        status: { in: ['ACCEPTED', 'PENDING'] },
        OR: [{ requesterId: viewerUserId }, { recipientId: viewerUserId }],
      },
      include: connectionWithUsersInclude,
      orderBy: { updatedAt: 'desc' },
    });

    const peerIds = rows.map((r) => (r.requesterId === viewerUserId ? r.recipientId : r.requesterId));
    const mutualMap = await this.hydrateMutualMap(db, viewerUserId, peerIds);

    const accepted: NetworkingConnectionItem[] = [];
    const incoming: NetworkingConnectionItem[] = [];
    const sent: NetworkingConnectionItem[] = [];

    for (const row of rows) {
      const mapped = this.mapConnectionRow(row, viewerUserId, mutualMap);
      if (row.status === 'ACCEPTED') {
        accepted.push(mapped);
      } else if (row.recipientId === viewerUserId) {
        incoming.push(mapped);
      } else {
        sent.push(mapped);
      }
    }

    return { accepted, incoming, sent };
  }

  async getMutualConnections(
    viewerUserId: string,
    targetUserId: string,
  ): Promise<ProfileConnectionSummary[]> {
    const db = this.client();
    if (viewerUserId === targetUserId) return [];
    const mutualMap = await this.hydrateMutualMap(db, viewerUserId, [targetUserId]);
    return mutualMap.get(targetUserId) ?? [];
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }> {
    const db = this.client();
    if (requesterId === recipientId) {
      throw new BadRequestError('Users cannot connect with themselves.');
    }

    try {
      const { conn, createdNotification } = await db.$transaction(async (tx) => {
        const recipientProfile = await tx.profile.findUnique({
          where: { userId: recipientId },
          select: { visibility: true, displayName: true },
        });
        if (!recipientProfile) {
          throw new NotFoundError('Developer profile not found.');
        }
        if (recipientProfile.visibility === 'PRIVATE') {
          throw new ForbiddenError('Cannot send a connection request to a private profile.');
        }

        // Check both (requester->recipient) and reversed (recipient->requester) pairs
        const existing = await tx.connection.findFirst({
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

        const requesterProfile = await tx.profile.findUnique({
          where: { userId: requesterId },
          select: { username: true, displayName: true, avatarUrl: true },
        });

        const conn = await tx.connection.create({
          data: {
            requesterId,
            recipientId,
            status: 'PENDING',
          },
          include: connectionWithUsersInclude,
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

      const mutualMap = await this.hydrateMutualMap(db, requesterId, [recipientId]);
      return {
        ...this.mapConnectionRow(conn, requesterId, mutualMap),
        notification: createdNotification,
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('A connection relationship already exists between these users.');
      }
      throw err;
    }
  }

  async acceptConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<NetworkingConnectionItem & { notification?: PersistedNotificationRecord }> {
    const db = this.client();

    const { conn, createdNotification } = await db.$transaction(async (tx) => {
      const existing = await tx.connection.findUnique({
        where: { id: connectionId },
      });
      if (!existing) {
        throw new NotFoundError('Connection request not found.');
      }
      if (existing.recipientId !== actorUserId) {
        throw new ForbiddenError('Only the recipient can accept a connection request.');
      }
      if (existing.status !== 'PENDING') {
        throw new ConflictError('Only pending connection requests can be accepted.');
      }

      const recipientProfile = await tx.profile.findUnique({
        where: { userId: actorUserId },
        select: { username: true, displayName: true, avatarUrl: true },
      });

      const conn = await tx.connection.update({
        where: { id: connectionId },
        data: { status: 'ACCEPTED' },
        include: connectionWithUsersInclude,
      });

      const notificationRow = await tx.notification.create({
        data: {
          recipientId: existing.requesterId,
          actorId: actorUserId,
          type: 'CONNECTION_ACCEPTED',
          message: `${recipientProfile?.displayName || 'A developer'} accepted your connection request.`,
        },
      });

      await tx.activity.createMany({
        data: [
          {
            userId: existing.requesterId,
            type: 'CONNECTION_ESTABLISHED',
            entityType: 'Connection',
            entityId: conn.id,
            metadata: { peerId: existing.recipientId },
          },
          {
            userId: existing.recipientId,
            type: 'CONNECTION_ESTABLISHED',
            entityType: 'Connection',
            entityId: conn.id,
            metadata: { peerId: existing.requesterId },
          },
        ],
      });

      return {
        conn,
        createdNotification: mapNotificationRow({
          ...notificationRow,
          actor: { profile: recipientProfile ?? null },
        }),
      };
    });

    const peerId = conn.requesterId === actorUserId ? conn.recipientId : conn.requesterId;
    const mutualMap = await this.hydrateMutualMap(db, actorUserId, [peerId]);
    return {
      ...this.mapConnectionRow(conn, actorUserId, mutualMap),
      notification: createdNotification,
    };
  }

  async rejectConnectionRequest(
    connectionId: string,
    actorUserId: string,
  ): Promise<{ id: string; status: 'DECLINED' }> {
    const db = this.client();

    return db.$transaction(async (tx) => {
      const existing = await tx.connection.findUnique({
        where: { id: connectionId },
      });
      if (!existing) {
        throw new NotFoundError('Connection request not found.');
      }
      if (existing.recipientId !== actorUserId) {
        throw new ForbiddenError('Only the recipient can reject a connection request.');
      }
      if (existing.status !== 'PENDING') {
        throw new ConflictError('Only pending connection requests can be rejected.');
      }

      const updated = await tx.connection.update({
        where: { id: connectionId },
        data: { status: 'DECLINED' },
        select: { id: true },
      });

      return { id: updated.id, status: 'DECLINED' };
    });
  }

  async removeConnection(connectionId: string, actorUserId: string): Promise<void> {
    const db = this.client();

    await db.$transaction(async (tx) => {
      const existing = await tx.connection.findUnique({
        where: { id: connectionId },
      });
      if (!existing) {
        throw new NotFoundError('Connection not found.');
      }
      if (existing.requesterId !== actorUserId && existing.recipientId !== actorUserId) {
        throw new ForbiddenError('Only connection participants can remove this relationship.');
      }

      await tx.connection.delete({ where: { id: connectionId } });
    });
  }

  async createEndorsement(
    endorserId: string,
    input: { recipientId: string; skillId: string; note?: string },
  ): Promise<EndorsementMutationResult & { notification?: PersistedNotificationRecord }> {
    const db = this.client();
    if (endorserId === input.recipientId) {
      throw new ForbiddenError('Developers cannot endorse their own skills.');
    }

    try {
      return await db.$transaction(async (tx) => {
        const acceptedConnection = await tx.connection.findFirst({
          where: {
            status: 'ACCEPTED',
            OR: [
              { requesterId: endorserId, recipientId: input.recipientId },
              { requesterId: input.recipientId, recipientId: endorserId },
            ],
          },
          select: { id: true },
        });
        if (!acceptedConnection) {
          throw new ForbiddenError(
            'You must have an accepted connection before endorsing this developer.',
          );
        }

        const recipientUserSkill = await tx.userSkill.findFirst({
          where: {
            userId: input.recipientId,
            OR: [{ skillId: input.skillId }, { id: input.skillId }],
          },
          include: { skill: true },
        });
        if (!recipientUserSkill) {
          throw new NotFoundError('Skill does not exist on this developer profile.');
        }

        const duplicate = await tx.endorsement.findUnique({
          where: {
            endorserId_recipientId_skillId: {
              endorserId,
              recipientId: input.recipientId,
              skillId: recipientUserSkill.skillId,
            },
          },
        });
        if (duplicate) {
          throw new ConflictError(
            `You have already endorsed ${recipientUserSkill.skill.name} for this developer.`,
          );
        }

        const endorserProfile = await tx.profile.findUnique({
          where: { userId: endorserId },
          select: { username: true, displayName: true, avatarUrl: true },
        });

        const endorsement = await tx.endorsement.create({
          data: {
            endorserId,
            recipientId: input.recipientId,
            skillId: recipientUserSkill.skillId,
            note: input.note?.trim() || null,
          },
        });

        const updatedSkill = await tx.userSkill.update({
          where: { id: recipientUserSkill.id },
          data: { endorsementCount: { increment: 1 } },
          select: { endorsementCount: true },
        });

        await tx.profile.update({
          where: { userId: input.recipientId },
          data: { endorsementCount: { increment: 1 } },
        });

        const notificationRow = await tx.notification.create({
          data: {
            recipientId: input.recipientId,
            actorId: endorserId,
            type: 'ENDORSEMENT',
            message: `${endorserProfile?.displayName || 'A connection'} endorsed you for ${recipientUserSkill.skill.name}.`,
          },
        });

        await tx.activity.create({
          data: {
            userId: endorserId,
            type: 'SKILL_ENDORSED',
            entityType: 'Endorsement',
            entityId: endorsement.id,
            metadata: {
              recipientId: input.recipientId,
              skillName: recipientUserSkill.skill.name,
            },
          },
        });

        return {
          endorsement: {
            id: endorsement.id,
            endorserId,
            endorserUsername: endorserProfile?.username ?? 'developer',
            endorserDisplayName: endorserProfile?.displayName ?? 'Developer',
            skillId: recipientUserSkill.skillId,
            skillName: recipientUserSkill.skill.name,
            note: endorsement.note,
            createdAt: endorsement.createdAt.toISOString(),
          },
          endorsementCount: updatedSkill.endorsementCount,
          notification: mapNotificationRow({
            ...notificationRow,
            actor: { profile: endorserProfile ?? null },
          }),
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('You have already endorsed this skill for this developer.');
      }
      throw err;
    }
  }

  async removeEndorsement(
    endorsementId: string,
    actorUserId: string,
  ): Promise<{ id: string; recipientId: string; skillId: string; endorsementCount: number }> {
    const db = this.client();

    return db.$transaction(async (tx) => {
      const existing = await tx.endorsement.findUnique({
        where: { id: endorsementId },
      });
      if (!existing) {
        throw new NotFoundError('Endorsement not found.');
      }
      if (existing.endorserId !== actorUserId) {
        throw new ForbiddenError('Only the endorser can remove this endorsement.');
      }

      await tx.endorsement.delete({ where: { id: endorsementId } });

      await tx.userSkill.updateMany({
        where: {
          userId: existing.recipientId,
          skillId: existing.skillId,
          endorsementCount: { gt: 0 },
        },
        data: { endorsementCount: { decrement: 1 } },
      });

      await tx.profile.updateMany({
        where: {
          userId: existing.recipientId,
          endorsementCount: { gt: 0 },
        },
        data: { endorsementCount: { decrement: 1 } },
      });

      const currentSkill = await tx.userSkill.findUnique({
        where: {
          userId_skillId: {
            userId: existing.recipientId,
            skillId: existing.skillId,
          },
        },
        select: { endorsementCount: true },
      });

      return {
        id: existing.id,
        recipientId: existing.recipientId,
        skillId: existing.skillId,
        endorsementCount: currentSkill?.endorsementCount ?? 0,
      };
    });
  }
}
