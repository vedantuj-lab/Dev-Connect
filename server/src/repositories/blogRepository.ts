import { Prisma, type PrismaClient } from '@prisma/client';
import type { BlogPostRecord } from '../../../shared/src/types.ts';
import {
  estimateReadingTimeMinutes,
  slugifySkill,
  slugifyTitle,
} from '../../../shared/src/validation.ts';
import { ConflictError, ForbiddenError, NotFoundError } from './authRepository.ts';

export interface BlogUpsertInput {
  title: string;
  slug?: string;
  summary: string;
  content: string;
  tags: string[];
  status: 'DRAFT' | 'PUBLISHED';
}

export interface BlogListFilter {
  q?: string;
  tag?: string;
  authorId?: string;
  mine?: boolean;
  status?: 'DRAFT' | 'PUBLISHED';
  viewerUserId?: string;
}

export interface BlogRepository {
  isReady(): boolean;
  listBlogs(filter: BlogListFilter): Promise<BlogPostRecord[]>;
  getBlogByIdOrSlug(identifier: string, viewerUserId?: string): Promise<BlogPostRecord | null>;
  createBlog(authorId: string, input: BlogUpsertInput): Promise<BlogPostRecord>;
  updateBlog(
    blogId: string,
    actorUserId: string,
    input: BlogUpsertInput,
  ): Promise<BlogPostRecord>;
  setBlogStatus(
    blogId: string,
    actorUserId: string,
    status: 'DRAFT' | 'PUBLISHED',
  ): Promise<BlogPostRecord>;
  deleteBlog(blogId: string, actorUserId: string): Promise<void>;
}

const blogAuthorInclude = {
  author: {
    select: {
      profile: {
        select: {
          username: true,
          displayName: true,
          headline: true,
          avatarUrl: true,
        },
      },
    },
  },
  tags: {
    orderBy: { name: 'asc' as const },
  },
};

function mapBlogRow(row: {
  id: string;
  authorId: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  readingTimeMinutes: number;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  tags: Array<{ name: string }>;
  author: {
    profile: {
      username: string;
      displayName: string;
      headline: string | null;
      avatarUrl: string | null;
    } | null;
  };
}): BlogPostRecord {
  return {
    id: row.id,
    authorId: row.authorId,
    authorUsername: row.author.profile?.username ?? 'developer',
    authorDisplayName: row.author.profile?.displayName ?? 'Developer',
    authorHeadline: row.author.profile?.headline ?? null,
    authorAvatarUrl: row.author.profile?.avatarUrl ?? null,
    title: row.title,
    slug: row.slug,
    summary: row.excerpt,
    content: row.content,
    tags: row.tags.map((t) => t.name),
    readingTimeMinutes: row.readingTimeMinutes,
    status: row.status,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaBlogRepository implements BlogRepository {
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

  private async resolveSlug(
    tx: Prisma.TransactionClient,
    title: string,
    explicitSlug?: string,
    excludeBlogId?: string,
  ): Promise<string> {
    if (explicitSlug?.trim()) {
      const normalized = slugifyTitle(explicitSlug);
      const clash = await tx.blogPost.findFirst({
        where: {
          slug: normalized,
          ...(excludeBlogId ? { id: { not: excludeBlogId } } : {}),
        },
        select: { id: true },
      });
      if (clash) {
        throw new ConflictError(`An article with slug "${normalized}" already exists.`);
      }
      return normalized;
    }

    const base = slugifyTitle(title);
    let candidate = base;
    let attempt = 1;
    while (attempt <= 30) {
      const clash = await tx.blogPost.findFirst({
        where: {
          slug: candidate,
          ...(excludeBlogId ? { id: { not: excludeBlogId } } : {}),
        },
        select: { id: true },
      });
      if (!clash) return candidate;
      attempt += 1;
      candidate = `${base.slice(0, 140)}-${attempt}`;
    }
    return `${base.slice(0, 120)}-${Date.now()}`;
  }

  private async resolveTags(
    tx: Prisma.TransactionClient,
    rawTags: string[],
  ): Promise<Array<{ id: string }>> {
    const deduped = new Map<string, string>();
    for (const raw of rawTags) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = slugifySkill(clean);
      if (!deduped.has(key)) {
        deduped.set(key, clean);
      }
    }

    const ids: Array<{ id: string }> = [];
    for (const [slug, name] of Array.from(deduped.entries()).slice(0, 8)) {
      const existing = await tx.blogTag.findFirst({
        where: {
          OR: [{ slug }, { name: { equals: name, mode: 'insensitive' } }],
        },
        select: { id: true },
      });
      if (existing) {
        ids.push({ id: existing.id });
      } else {
        const created = await tx.blogTag.create({
          data: { name, slug },
          select: { id: true },
        });
        ids.push({ id: created.id });
      }
    }
    return ids;
  }

  async listBlogs(filter: BlogListFilter): Promise<BlogPostRecord[]> {
    const db = this.client();
    const isMineQuery = Boolean(filter.mine && filter.viewerUserId);
    const search = filter.q?.trim();
    const tagFilter = filter.tag?.trim();

    const rows = await db.blogPost.findMany({
      where: {
        // Drafts must NEVER appear in public listings
        ...(isMineQuery
          ? {
              authorId: filter.viewerUserId,
              ...(filter.status ? { status: filter.status } : {}),
            }
          : {
              status: 'PUBLISHED',
              ...(filter.authorId ? { authorId: filter.authorId } : {}),
            }),
        ...(tagFilter
          ? {
              tags: {
                some: {
                  OR: [
                    { slug: slugifySkill(tagFilter) },
                    { name: { equals: tagFilter, mode: 'insensitive' } },
                  ],
                },
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { excerpt: { contains: search, mode: 'insensitive' } },
                { content: { contains: search, mode: 'insensitive' } },
                { tags: { some: { name: { contains: search, mode: 'insensitive' } } } },
              ],
            }
          : {}),
      },
      include: blogAuthorInclude,
      orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
    });

    return rows.map(mapBlogRow);
  }

  async getBlogByIdOrSlug(
    identifier: string,
    viewerUserId?: string,
  ): Promise<BlogPostRecord | null> {
    const db = this.client();
    const row = await db.blogPost.findFirst({
      where: {
        OR: [{ id: identifier }, { slug: identifier }],
      },
      include: blogAuthorInclude,
    });
    if (!row) return null;

    if (row.status === 'DRAFT' && row.authorId !== viewerUserId) {
      throw new ForbiddenError('This article is an unpublished draft.');
    }
    return mapBlogRow(row);
  }

  async createBlog(authorId: string, input: BlogUpsertInput): Promise<BlogPostRecord> {
    const db = this.client();
    const readingTimeMinutes = estimateReadingTimeMinutes(input.content);

    const created = await db.$transaction(async (tx) => {
      const slug = await this.resolveSlug(tx, input.title, input.slug);
      const tagConnections = await this.resolveTags(tx, input.tags);
      const publishedAt = input.status === 'PUBLISHED' ? new Date() : null;

      const post = await tx.blogPost.create({
        data: {
          authorId,
          title: input.title.trim(),
          slug,
          excerpt: input.summary.trim(),
          content: input.content,
          readingTimeMinutes,
          status: input.status,
          publishedAt,
          tags: { connect: tagConnections },
        },
        include: blogAuthorInclude,
      });

      if (input.status === 'PUBLISHED') {
        await tx.activity.create({
          data: {
            userId: authorId,
            type: 'BLOG_PUBLISHED',
            entityType: 'BlogPost',
            entityId: post.id,
            metadata: { title: post.title, slug: post.slug },
          },
        });
      }

      return post;
    });

    return mapBlogRow(created);
  }

  async updateBlog(
    blogId: string,
    actorUserId: string,
    input: BlogUpsertInput,
  ): Promise<BlogPostRecord> {
    const db = this.client();
    const existing = await db.blogPost.findUnique({ where: { id: blogId } });
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only edit technical articles that you authored.');
    }

    const readingTimeMinutes = estimateReadingTimeMinutes(input.content);

    const updated = await db.$transaction(async (tx) => {
      const slug = input.slug?.trim()
        ? await this.resolveSlug(tx, input.title, input.slug, blogId)
        : existing.title !== input.title.trim()
          ? await this.resolveSlug(tx, input.title, undefined, blogId)
          : existing.slug;

      const tagConnections = await this.resolveTags(tx, input.tags);
      const newlyPublished = existing.status === 'DRAFT' && input.status === 'PUBLISHED';
      const publishedAt =
        input.status === 'PUBLISHED' ? (existing.publishedAt ?? new Date()) : null;

      const post = await tx.blogPost.update({
        where: { id: blogId },
        data: {
          title: input.title.trim(),
          slug,
          excerpt: input.summary.trim(),
          content: input.content,
          readingTimeMinutes,
          status: input.status,
          publishedAt,
          tags: { set: tagConnections },
        },
        include: blogAuthorInclude,
      });

      if (newlyPublished) {
        await tx.activity.create({
          data: {
            userId: actorUserId,
            type: 'BLOG_PUBLISHED',
            entityType: 'BlogPost',
            entityId: post.id,
            metadata: { title: post.title, slug: post.slug },
          },
        });
      }

      return post;
    });

    return mapBlogRow(updated);
  }

  async setBlogStatus(
    blogId: string,
    actorUserId: string,
    status: 'DRAFT' | 'PUBLISHED',
  ): Promise<BlogPostRecord> {
    const db = this.client();
    const existing = await db.blogPost.findUnique({ where: { id: blogId } });
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only change publication status for your own articles.');
    }

    const updated = await db.$transaction(async (tx) => {
      const newlyPublished = existing.status === 'DRAFT' && status === 'PUBLISHED';
      const publishedAt =
        status === 'PUBLISHED' ? (existing.publishedAt ?? new Date()) : null;

      const post = await tx.blogPost.update({
        where: { id: blogId },
        data: {
          status,
          publishedAt,
        },
        include: blogAuthorInclude,
      });

      if (newlyPublished) {
        await tx.activity.create({
          data: {
            userId: actorUserId,
            type: 'BLOG_PUBLISHED',
            entityType: 'BlogPost',
            entityId: post.id,
            metadata: { title: post.title, slug: post.slug },
          },
        });
      }

      return post;
    });

    return mapBlogRow(updated);
  }

  async deleteBlog(blogId: string, actorUserId: string): Promise<void> {
    const db = this.client();
    const existing = await db.blogPost.findUnique({ where: { id: blogId } });
    if (!existing) throw new NotFoundError('Article not found.');
    if (existing.authorId !== actorUserId) {
      throw new ForbiddenError('You can only delete technical articles that you authored.');
    }

    await db.blogPost.delete({ where: { id: blogId } });
  }
}
