export type SocialPlatform = 'github' | 'linkedin' | 'x';

export interface ConfiguredSocialLink {
  platform: SocialPlatform;
  name: string;
  ariaLabel: string;
  href: string;
}

export type SocialLinksInput = Partial<Record<SocialPlatform, string | undefined>>;

function normalizeExternalHttpUrl(rawUrl?: string): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getConfiguredSocialLinks(
  overrides?: SocialLinksInput,
): ConfiguredSocialLink[] {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

  const candidates: Array<{
    platform: SocialPlatform;
    name: string;
    ariaLabel: string;
    rawUrl: string | undefined;
  }> = [
    {
      platform: 'github',
      name: 'GitHub',
      ariaLabel: 'DevConnect Pro on GitHub',
      rawUrl: overrides ? overrides.github : env.VITE_SOCIAL_GITHUB_URL,
    },
    {
      platform: 'linkedin',
      name: 'LinkedIn',
      ariaLabel: 'DevConnect Pro on LinkedIn',
      rawUrl: overrides ? overrides.linkedin : env.VITE_SOCIAL_LINKEDIN_URL,
    },
    {
      platform: 'x',
      name: 'X',
      ariaLabel: 'DevConnect Pro on X',
      rawUrl: overrides ? overrides.x : env.VITE_SOCIAL_X_URL,
    },
  ];

  return candidates.flatMap((entry) => {
    const safeHref = normalizeExternalHttpUrl(entry.rawUrl);
    if (!safeHref) {
      return [];
    }

    return [
      {
        platform: entry.platform,
        name: entry.name,
        ariaLabel: entry.ariaLabel,
        href: safeHref,
      },
    ];
  });
}
