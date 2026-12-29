import { describe, expect, it } from 'vitest';
import {
  blogInputSchema,
  estimateReadingTimeMinutes,
  profileUpdateSchema,
  projectInputSchema,
  slugifyTitle,
} from './validation.ts';

describe('Shared validation schemas and helpers', () => {
  it('slugifies titles safely and estimates reading time', () => {
    expect(slugifyTitle('Designing Zero-Trust Firestore Rules!')).toBe(
      'designing-zero-trust-firestore-rules',
    );
    expect(estimateReadingTimeMinutes('word '.repeat(450))).toBe(3);
  });

  it('rejects javascript: URLs in project inputs', () => {
    const parsed = projectInputSchema.safeParse({
      title: 'Rate Limiter',
      summary: 'A distributed token bucket rate limiter in TypeScript.',
      repositoryUrl: 'javascript:alert(1)',
      liveUrl: 'https://example.dev',
      techStack: ['TypeScript'],
      visibility: 'public',
      featured: false,
    });
    expect(parsed.success).toBe(false);
  });

  it('validates developer profile updates and blog inputs', () => {
    expect(
      profileUpdateSchema.safeParse({
        username: 'dev_user-1',
        displayName: 'Dev User',
        headline: 'Full-Stack Engineer',
        bio: 'Building reliable web systems.',
        location: 'Remote',
        githubHandle: 'devuser',
        websiteUrl: 'https://devuser.io',
        skills: ['TypeScript', 'React'],
        openToWork: true,
        visibility: 'public',
      }).success,
    ).toBe(true);

    expect(
      blogInputSchema.safeParse({
        title: 'Clean Express Boundaries',
        excerpt: 'Separating validation, persistence, and transport cleanly.',
        content: 'Detailed engineering guide with more than twenty characters.',
        tags: ['Express', 'TypeScript'],
        status: 'published',
      }).success,
    ).toBe(true);
  });
});
