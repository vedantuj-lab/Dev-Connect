import { z } from 'zod';
import type { ProfileCompletionResult } from './types.ts';

/**
 * Validation constants kept strictly synchronized with firebase-blueprint.json,
 * firestore.rules, and Prisma PostgreSQL field constraints.
 */
export const FIELD_LIMITS = {
  username: { min: 2, max: 40, pattern: /^[a-zA-Z0-9_-]+$/ },
  displayName: { min: 1, max: 80 },
  headline: { max: 140 },
  bio: { max: 1500 },
  location: { max: 80 },
  githubHandle: { max: 60 },
  websiteUrl: { max: 240 },
  avatarUrl: { max: 500 },
  skillsMaxCount: 15,
  interestsMaxCount: 12,
  skillItemMaxLength: 60,
  projectTitle: { min: 2, max: 100 },
  projectSummary: { min: 10, max: 500 },
  projectDescription: { max: 10000 },
  projectUrlMax: 300,
  techStackMaxCount: 12,
  blogTitle: { min: 3, max: 140 },
  blogSlug: { min: 3, max: 160 },
  blogExcerpt: { min: 10, max: 400 },
  blogContent: { min: 20, max: 30000 },
  blogTagsMaxCount: 8,
  endorsementSkill: { min: 1, max: 50 },
  endorsementNoteMax: 280,
  notificationMessage: { min: 1, max: 280 },
  maxUploadBytes: 2 * 1024 * 1024, // 2 MB strict upload limit
} as const;

export const safeOptionalUrlSchema = z
  .string()
  .max(FIELD_LIMITS.projectUrlMax)
  .refine(
    (val) => {
      if (!val.trim()) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL must start with https:// or http://' },
  );

export const profileUpdateSchema = z.object({
  username: z
    .string()
    .trim()
    .min(FIELD_LIMITS.username.min)
    .max(FIELD_LIMITS.username.max)
    .regex(
      FIELD_LIMITS.username.pattern,
      'Only letters, numbers, underscores, and hyphens are allowed',
    ),
  displayName: z.string().trim().min(FIELD_LIMITS.displayName.min).max(FIELD_LIMITS.displayName.max),
  headline: z.string().trim().max(FIELD_LIMITS.headline.max).optional().default(''),
  bio: z.string().trim().max(FIELD_LIMITS.bio.max).optional().default(''),
  location: z.string().trim().max(FIELD_LIMITS.location.max).optional().default(''),
  githubHandle: z.string().trim().max(FIELD_LIMITS.githubHandle.max).optional().default(''),
  githubUrl: safeOptionalUrlSchema.optional().default(''),
  linkedinUrl: safeOptionalUrlSchema.optional().default(''),
  websiteUrl: safeOptionalUrlSchema.optional().default(''),
  interests: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .max(FIELD_LIMITS.interestsMaxCount)
    .optional()
    .default([]),
  skills: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .max(FIELD_LIMITS.skillsMaxCount),
  openToWork: z.boolean(),
  visibility: z.enum(['public', 'private']),
});

export const v1ProfileUpdateSchema = z.object({
  username: z
    .string()
    .trim()
    .min(FIELD_LIMITS.username.min)
    .max(FIELD_LIMITS.username.max)
    .regex(
      FIELD_LIMITS.username.pattern,
      'Only letters, numbers, underscores, and hyphens are allowed',
    ),
  displayName: z.string().trim().min(FIELD_LIMITS.displayName.min).max(FIELD_LIMITS.displayName.max),
  headline: z.string().trim().max(FIELD_LIMITS.headline.max).optional().default(''),
  bio: z.string().trim().max(FIELD_LIMITS.bio.max).optional().default(''),
  location: z.string().trim().max(FIELD_LIMITS.location.max).optional().default(''),
  interests: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .max(FIELD_LIMITS.interestsMaxCount)
    .optional()
    .default([]),
  githubHandle: z.string().trim().max(FIELD_LIMITS.githubHandle.max).optional().default(''),
  githubUrl: safeOptionalUrlSchema.optional().default(''),
  linkedinUrl: safeOptionalUrlSchema.optional().default(''),
  websiteUrl: safeOptionalUrlSchema.optional().default(''),
  openToWork: z.boolean(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']),
});

export const v1SkillInputSchema = z.object({
  name: z.string().trim().min(1, 'Skill name is required').max(FIELD_LIMITS.skillItemMaxLength),
  category: z.string().trim().max(40).optional(),
  proficiency: z.number().int().min(1).max(5).optional().default(4),
});

export const projectInputSchema = z.object({
  title: z.string().trim().min(FIELD_LIMITS.projectTitle.min).max(FIELD_LIMITS.projectTitle.max),
  summary: z.string().trim().min(FIELD_LIMITS.projectSummary.min).max(FIELD_LIMITS.projectSummary.max),
  description: z.string().trim().max(FIELD_LIMITS.projectDescription.max).optional().default(''),
  repositoryUrl: safeOptionalUrlSchema.optional().default(''),
  liveUrl: safeOptionalUrlSchema.optional().default(''),
  techStack: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .min(1, 'Add at least one technology')
    .max(FIELD_LIMITS.techStackMaxCount),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional().default('PUBLISHED'),
  visibility: z.enum(['public', 'private']),
  featured: z.boolean(),
});

export const v1ProjectInputSchema = z.object({
  title: z.string().trim().min(FIELD_LIMITS.projectTitle.min).max(FIELD_LIMITS.projectTitle.max),
  summary: z.string().trim().min(FIELD_LIMITS.projectSummary.min).max(FIELD_LIMITS.projectSummary.max),
  description: z.string().trim().max(FIELD_LIMITS.projectDescription.max).optional().default(''),
  repositoryUrl: safeOptionalUrlSchema.optional().default(''),
  liveUrl: safeOptionalUrlSchema.optional().default(''),
  imageUrl: safeOptionalUrlSchema.optional().default(''),
  imagePublicId: z.string().trim().max(240).optional().default(''),
  techStack: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .min(1, 'Add at least one technology')
    .max(FIELD_LIMITS.techStackMaxCount),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional().default('PUBLISHED'),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional().default('PUBLIC'),
  featured: z.boolean().optional().default(false),
});

export const githubImportInputSchema = z.object({
  githubRepoId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(FIELD_LIMITS.projectTitle.max),
  description: z.string().trim().max(FIELD_LIMITS.projectSummary.max).optional().nullable(),
  htmlUrl: safeOptionalUrlSchema,
  homepage: safeOptionalUrlSchema.optional().nullable(),
  topics: z.array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength)).max(12).optional().default([]),
  language: z.string().trim().max(40).optional().nullable(),
});

export const blogInputSchema = z.object({
  title: z.string().trim().min(FIELD_LIMITS.blogTitle.min).max(FIELD_LIMITS.blogTitle.max),
  excerpt: z.string().trim().min(FIELD_LIMITS.blogExcerpt.min).max(FIELD_LIMITS.blogExcerpt.max),
  content: z.string().trim().min(FIELD_LIMITS.blogContent.min).max(FIELD_LIMITS.blogContent.max),
  tags: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .max(FIELD_LIMITS.blogTagsMaxCount),
  status: z.enum(['draft', 'published']),
});

export const v1BlogInputSchema = z.object({
  title: z.string().trim().min(FIELD_LIMITS.blogTitle.min).max(FIELD_LIMITS.blogTitle.max),
  slug: z
    .string()
    .trim()
    .min(FIELD_LIMITS.blogSlug.min)
    .max(FIELD_LIMITS.blogSlug.max)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  summary: z.string().trim().min(FIELD_LIMITS.blogExcerpt.min).max(FIELD_LIMITS.blogExcerpt.max),
  content: z.string().trim().min(FIELD_LIMITS.blogContent.min).max(FIELD_LIMITS.blogContent.max),
  tags: z
    .array(z.string().trim().min(1).max(FIELD_LIMITS.skillItemMaxLength))
    .max(FIELD_LIMITS.blogTagsMaxCount)
    .optional()
    .default([]),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional().default('DRAFT'),
});

export function isSafeMarkdownUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  // Strip invisible control chars & whitespace often used in protocol obfuscation (e.g. java\nscript:)
  // eslint-disable-next-line no-control-regex
  const cleaned = rawUrl.replace(/[\u0000-\u0020\u007F]/g, '').trim();
  if (!cleaned) return false;
  if (cleaned.startsWith('/') && !cleaned.startsWith('//')) return true;
  if (cleaned.startsWith('#')) return true;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function findUnsafeMarkdownUrls(markdown: string): string[] {
  // Ignore fenced code blocks (``` ... ```) so technical discussions in code aren't blocked
  const withoutCodeFences = markdown.replace(/```[\s\S]*?```/g, '');
  const unsafe: string[] = [];

  // Match Markdown links/images [text](url) or ![alt](url)
  const mdLinkRegex = /!?\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdLinkRegex.exec(withoutCodeFences)) !== null) {
    const url = match[1];
    if (url && !isSafeMarkdownUrl(url)) {
      unsafe.push(url);
    }
  }

  // Match HTML href/src attributes outside code blocks
  const htmlAttrRegex = /(?:href|src)\s*=\s*["']([^"']+)["']/gi;
  while ((match = htmlAttrRegex.exec(withoutCodeFences)) !== null) {
    const url = match[1];
    if (url && !isSafeMarkdownUrl(url)) {
      unsafe.push(url);
    }
  }

  return unsafe;
}

export const registerInputSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .min(FIELD_LIMITS.username.min)
    .max(FIELD_LIMITS.username.max)
    .regex(FIELD_LIMITS.username.pattern),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
});

export const loginInputSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(128),
});

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120);
  return base.length >= 3 ? base : `item-${Date.now()}`;
}

export function slugifySkill(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9+#.\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return slug || `skill-${Date.now()}`;
}

export function estimateReadingTimeMinutes(markdownContent: string): number {
  const words = markdownContent.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(180, Math.ceil(words / 200)));
}

export function calculateProfileCompletion(input: {
  displayName?: string | null;
  avatarUrl?: string | null;
  headline?: string | null;
  bio?: string | null;
  location?: string | null;
  skillsCount: number;
  interestsCount: number;
  githubUrl?: string | null;
  githubHandle?: string | null;
  linkedinUrl?: string | null;
  websiteUrl?: string | null;
}): ProfileCompletionResult {
  const checks: Array<{ label: string; done: boolean }> = [
    { label: 'Profile photo', done: Boolean(input.avatarUrl?.trim()) },
    { label: 'Professional headline', done: Boolean(input.headline?.trim()) },
    { label: 'Engineering biography', done: Boolean(input.bio?.trim()) },
    { label: 'Location', done: Boolean(input.location?.trim()) },
    { label: 'Core technical skills', done: input.skillsCount > 0 },
    { label: 'Technical interests', done: input.interestsCount > 0 },
    {
      label: 'GitHub profile link',
      done: Boolean(input.githubUrl?.trim() || input.githubHandle?.trim()),
    },
    {
      label: 'LinkedIn or website link',
      done: Boolean(input.linkedinUrl?.trim() || input.websiteUrl?.trim()),
    },
  ];

  const completedCount = checks.filter((c) => c.done).length;
  const totalCount = checks.length;
  const score = Math.round((completedCount / totalCount) * 100);
  const missingFields = checks.filter((c) => !c.done).map((c) => c.label);

  return { score, completedCount, totalCount, missingFields };
}

export const v1DeveloperDiscoveryQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  skill: z.string().trim().max(60).optional().default(''),
  location: z.string().trim().max(80).optional().default(''),
  interest: z.string().trim().max(60).optional().default(''),
  openToWork: z.enum(['true', 'false', '']).optional().default(''),
  sort: z.enum(['relevance', 'recent', 'alphabetical']).optional().default('relevance'),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(24).optional().default(12),
});

export const COMPLEMENTARY_SKILL_GRAPH: Record<string, string[]> = {
  react: ['node.js', 'typescript', 'graphql', 'postgresql', 'tailwind css', 'next.js'],
  'next.js': ['postgresql', 'prisma', 'graphql', 'docker', 'typescript'],
  typescript: ['postgresql', 'prisma', 'docker', 'node.js', 'react', 'graphql'],
  'node.js': ['react', 'typescript', 'postgresql', 'redis', 'docker', 'kubernetes'],
  postgresql: ['typescript', 'node.js', 'prisma', 'go', 'python', 'redis'],
  prisma: ['postgresql', 'react', 'next.js', 'typescript'],
  python: ['postgresql', 'fastapi', 'docker', 'react', 'typescript'],
  go: ['kubernetes', 'docker', 'grpc', 'postgresql', 'typescript'],
  rust: ['webassembly', 'typescript', 'postgresql', 'kubernetes'],
  docker: ['kubernetes', 'node.js', 'go', 'python', 'terraform'],
  kubernetes: ['docker', 'go', 'terraform', 'prometheus'],
  graphql: ['react', 'typescript', 'node.js', 'postgresql'],
};

export function evaluateDeveloperRecommendation(input: {
  viewerSkills: string[];
  viewerInterests: string[];
  viewerAcceptedPeerIds: Set<string>;
  candidateSkills: string[];
  candidateInterests: string[];
  candidateAcceptedPeers: Array<{ userId: string; displayName: string }>;
}): {
  score: number;
  reasons: Array<{
    type: 'shared_skill' | 'complementary_skill' | 'shared_interest' | 'mutual_connection';
    label: string;
    items: string[];
  }>;
  summary: string;
} {
  const viewerSkillMap = new Map(input.viewerSkills.map((s) => [s.toLowerCase().trim(), s.trim()]));
  const viewerInterestMap = new Map(
    input.viewerInterests.map((i) => [i.toLowerCase().trim(), i.trim()]),
  );

  const sharedSkills: string[] = [];
  const complementaryTargetSet = new Set<string>();
  for (const vsKey of viewerSkillMap.keys()) {
    const complements = COMPLEMENTARY_SKILL_GRAPH[vsKey] ?? [];
    for (const comp of complements) {
      if (!viewerSkillMap.has(comp)) {
        complementaryTargetSet.add(comp);
      }
    }
  }

  const complementarySkills: string[] = [];
  for (const cs of input.candidateSkills) {
    const key = cs.toLowerCase().trim();
    if (viewerSkillMap.has(key)) {
      sharedSkills.push(cs);
    } else if (complementaryTargetSet.has(key)) {
      complementarySkills.push(cs);
    }
  }

  const sharedInterests: string[] = [];
  for (const ci of input.candidateInterests) {
    if (viewerInterestMap.has(ci.toLowerCase().trim())) {
      sharedInterests.push(ci);
    }
  }

  const mutualPeers = input.candidateAcceptedPeers
    .filter((p) => input.viewerAcceptedPeerIds.has(p.userId))
    .map((p) => p.displayName);

  const reasons: Array<{
    type: 'shared_skill' | 'complementary_skill' | 'shared_interest' | 'mutual_connection';
    label: string;
    items: string[];
  }> = [];

  let score = 0;

  if (sharedSkills.length > 0) {
    score += sharedSkills.length * 30;
    reasons.push({
      type: 'shared_skill',
      label: `Shared ${sharedSkills.length === 1 ? 'skill' : 'skills'}`,
      items: sharedSkills.slice(0, 4),
    });
  }

  if (complementarySkills.length > 0) {
    score += complementarySkills.length * 18;
    reasons.push({
      type: 'complementary_skill',
      label: `Complementary ${complementarySkills.length === 1 ? 'skill' : 'skills'}`,
      items: complementarySkills.slice(0, 4),
    });
  }

  if (sharedInterests.length > 0) {
    score += sharedInterests.length * 20;
    reasons.push({
      type: 'shared_interest',
      label: `Shared ${sharedInterests.length === 1 ? 'interest' : 'interests'}`,
      items: sharedInterests.slice(0, 4),
    });
  }

  if (mutualPeers.length > 0) {
    score += mutualPeers.length * 25;
    reasons.push({
      type: 'mutual_connection',
      label: `${mutualPeers.length} mutual ${mutualPeers.length === 1 ? 'connection' : 'connections'}`,
      items: mutualPeers.slice(0, 3),
    });
  }

  const summaryParts = reasons.map((r) => `${r.label}: ${r.items.join(', ')}`);
  return {
    score,
    reasons,
    summary: summaryParts.join(' · '),
  };
}

export const v1EndorsementInputSchema = z.object({
  recipientId: z.string().trim().min(1, 'Recipient developer ID is required').max(120),
  skillId: z.string().trim().min(1, 'Skill ID is required').max(120),
  note: z
    .string()
    .trim()
    .max(FIELD_LIMITS.endorsementNoteMax, 'Note must be 280 characters or fewer')
    .optional()
    .default(''),
});

