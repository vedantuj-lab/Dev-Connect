import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getConfiguredSocialLinks } from '../lib/socialLinks.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { LANDING_VIDEO_URL, LandingPage } from './LandingPage.tsx';

function mockMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('LandingPage cinematic layout, navigation, hero & bottom section', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      sessionUser: null,
      firebaseUser: null,
      profile: null,
      csrfToken: null,
      authReady: true,
    });
  });

  it('renders three-line centered Inter hero heading and large-screen left decorative section with required stagger delays', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const heading = screen.getByTestId('landing-hero-heading');
    expect(heading.textContent).toContain('Build Your Identity');
    expect(heading.textContent).toContain('Connect Beyond Code');
    expect(heading.textContent).toContain('Grow With DevConnect');
    expect(heading.className).toContain('font-inter');
    expect(heading.className).toContain('font-normal');
    expect(heading.className).toContain('text-[#FFFFFF]');
    expect(heading.className).toContain('text-center');
    expect(heading.className).toContain('sm:text-[40px]');
    expect(heading.className).toContain('md:text-[48px]');
    expect(heading.className).toContain('lg:text-[60px]');
    expect(heading.className).toContain('xl:text-[72px]');
    expect(heading.className).toContain('anim-stagger');
    expect(heading.style.animationDelay).toBe('0.5s');

    const leftDecor = screen.getByTestId('landing-left-decorative');
    expect(leftDecor.className).toContain('hidden');
    expect(leftDecor.className).toContain('lg:flex');
    expect(leftDecor.className).toContain('anim-stagger');
    expect(leftDecor.style.animationDelay).toBe('0.4s');
    expect(leftDecor.textContent).toContain('Discover developers.');
    expect(leftDecor.textContent).toContain('Share your creations.');
    expect(leftDecor.textContent).toContain('Build what comes next.');
    expect(leftDecor.textContent).toContain('Connected by Code');
    expect(leftDecor.textContent).toContain('01');
  });

  it('renders geometric SVG brand logo, spaced wordmark, staggered octagonal nav links, and video overlay', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const outer = screen.getByTestId('landing-outer-container');
    expect(outer.className).toContain('bg-[#000000]');
    expect(outer.className).toContain('p-[12px]');
    expect(outer.className).toContain('md:p-[16px]');
    expect(outer.className).toContain('lg:h-screen');

    const inner = screen.getByTestId('landing-inner-container');
    expect(inner.className).toContain('rounded-[16px]');
    expect(inner.className).toContain('bg-[#000000]');
    expect(inner.className).toContain('overflow-hidden');
    expect(inner.className).toContain('relative');
    expect(inner.className).toContain('flex');
    expect(inner.className).toContain('flex-col');

    const navbar = screen.getByTestId('landing-navbar');
    expect(navbar.className).toContain('relative');
    expect(navbar.className).toContain('z-20');
    expect(navbar.className).toContain('flex');
    expect(navbar.className).toContain('justify-between');

    const brandLink = screen.getByTestId('landing-brand-link');
    expect(brandLink.className).toContain('anim-stagger');
    expect(brandLink.style.animationDelay).toBe('0.1s');
    expect(brandLink.getAttribute('href')).toBe('/');

    const logoSvg = screen.getByTestId('devconnect-logo-svg');
    expect(logoSvg.tagName.toLowerCase()).toBe('svg');
    expect(logoSvg.getAttribute('class')).toContain('text-[#FFFFFF]');
    expect(screen.getByText('DEVCONNECT').className).toContain('uppercase');
    expect(screen.getByText('DEVCONNECT').className).toContain('font-light');
    expect(screen.getByText('PRO')).toBeTruthy();

    const navActions = screen.getByTestId('landing-nav-actions');
    expect(navActions.className).toContain('anim-stagger');
    expect(navActions.style.animationDelay).toBe('0.2s');

    const exploreLink = screen.getByRole('link', { name: 'Explore Developers' });
    expect(exploreLink.getAttribute('href')).toBe('/discover');
    expect(exploreLink.querySelector('.btn-cut-border.btn-cut-sm')).toBeTruthy();
    expect(exploreLink.querySelector('button')).toBeNull();

    const joinLink = screen.getByRole('link', { name: 'Join DevConnect' });
    expect(joinLink.getAttribute('href')).toBe('/register');
    const joinInner = joinLink.querySelector('.btn-cut');
    expect(joinInner?.className).toContain('bg-[#FFFFFF]');
    expect(joinInner?.className).toContain('text-[#000000]');
    expect(joinLink.querySelector('button')).toBeNull();

    const video = screen.getByTestId('landing-bg-video') as HTMLVideoElement;
    expect(video.getAttribute('src')).toBe(LANDING_VIDEO_URL);
    expect(video.autoplay).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.className).toContain('object-cover');
    expect(video.className).toContain('absolute');
    expect(video.className).toContain('anim-fade');
    expect(video.style.animationDelay).toBe('0.2s');

    expect(screen.getByTestId('landing-video-overlay')).toBeTruthy();
  });

  it('renders the three-column bottom section with staggered delays, white octagonal Get Started CTA, and real fallback navigation when social URLs are unconfigured', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const bottomSection = screen.getByTestId('landing-bottom-section');
    expect(bottomSection.className).toContain('grid-cols-1');
    expect(bottomSection.className).toContain('lg:grid-cols-3');

    const col1 = screen.getByTestId('landing-bottom-col-1');
    expect(col1.className).toContain('anim-stagger');
    expect(col1.className).toContain('max-w-[260px]');
    expect(col1.style.animationDelay).toBe('0.7s');
    expect(col1.textContent).toContain(
      'A professional space where developers showcase their work, exchange knowledge, and build meaningful connections.',
    );

    const col2 = screen.getByTestId('landing-bottom-col-2');
    expect(col2.className).toContain('anim-stagger');
    expect(col2.style.animationDelay).toBe('0.85s');
    expect(col2.textContent).toContain('Build. Connect. Grow.');

    const getStartedLink = screen.getByTestId('landing-get-started-link');
    expect(getStartedLink.getAttribute('href')).toBe('/register');
    expect(getStartedLink.textContent).toContain('Get Started');
    const getStartedVisual = getStartedLink.querySelector('.btn-cut');
    expect(getStartedVisual?.className).toContain('bg-[#FFFFFF]');
    expect(getStartedVisual?.className).toContain('text-[#000000]');
    expect(screen.getByTestId('landing-get-started-arrow').getAttribute('class')).toContain(
      'group-hover:translate-x-1',
    );

    const col3 = screen.getByTestId('landing-bottom-col-3');
    expect(col3.className).toContain('anim-stagger');
    expect(col3.style.animationDelay).toBe('1s');

    // No invented social URLs or decorative dead buttons when unconfigured
    expect(screen.queryByTestId('landing-social-github')).toBeNull();
    expect(screen.queryByTestId('landing-social-linkedin')).toBeNull();
    expect(screen.queryByTestId('landing-social-x')).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign In' }).getAttribute('href')).toBe('/login');
    expect(screen.getByRole('link', { name: 'Technical Blogs' }).getAttribute('href')).toBe(
      '/blogs',
    );
    expect(screen.getByRole('link', { name: 'Portfolios' }).getAttribute('href')).toBe('/portfolio');
  });

  it('renders 40px white octagonal GitHub, LinkedIn, and X icon buttons with black SVGs only for real configured URLs', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage
          socialLinksOverride={{
            github: 'https://github.com/devconnect-org',
            linkedin: 'https://linkedin.com/company/devconnect-org',
            x: 'https://x.com/devconnect_org',
          }}
        />
      </MemoryRouter>,
    );

    const github = screen.getByRole('link', { name: 'DevConnect Pro on GitHub' });
    const linkedin = screen.getByRole('link', { name: 'DevConnect Pro on LinkedIn' });
    const xLink = screen.getByRole('link', { name: 'DevConnect Pro on X' });

    expect(github.getAttribute('href')).toBe('https://github.com/devconnect-org');
    expect(linkedin.getAttribute('href')).toBe('https://linkedin.com/company/devconnect-org');
    expect(xLink.getAttribute('href')).toBe('https://x.com/devconnect_org');

    for (const el of [github, linkedin, xLink]) {
      expect(el.getAttribute('target')).toBe('_blank');
      expect(el.getAttribute('rel')).toContain('noopener');
      const box = el.querySelector('.btn-cut.btn-cut-sm');
      expect(box?.className).toContain('h-10');
      expect(box?.className).toContain('w-10');
      expect(box?.className).toContain('bg-[#FFFFFF]');
      expect(box?.className).toContain('text-[#000000]');
      expect(el.querySelector('svg')).toBeTruthy();
    }
  });

  it('rejects invalid or non-http protocols in getConfiguredSocialLinks', () => {
    const valid = getConfiguredSocialLinks({
      github: 'https://github.com/valid',
      linkedin: 'javascript:alert(1)',
      x: '',
    });
    expect(valid).toHaveLength(1);
    expect(valid[0].platform).toBe('github');
  });

  it('toggles accessible mobile navigation menu with Explore Developers and Join DevConnect links and closes on Escape', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const toggle = screen.getByRole('button', { name: /Open navigation menu/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const mobileNav = screen.getByRole('navigation', { name: /Mobile landing navigation/i });
    expect(mobileNav).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Explore Developers' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('link', { name: 'Join DevConnect' }).length).toBeGreaterThanOrEqual(2);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: /Mobile landing navigation/i })).toBeNull();
  });

  it('switches cleanly to dark gradient fallback without broken media elements when video fails to load', () => {
    mockMatchMedia(false);

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const video = screen.getByTestId('landing-bg-video');
    fireEvent.error(video);

    expect(screen.queryByTestId('landing-bg-video')).toBeNull();
    expect(screen.getByTestId('landing-fallback-bg')).toBeTruthy();
    expect(screen.getByTestId('landing-hero-heading').textContent).toContain('Build Your Identity');
    expect(screen.getByRole('link', { name: 'Explore Developers' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join DevConnect' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Get Started/i }).getAttribute('href')).toBe('/register');
  });

  it('respects prefers-reduced-motion by omitting background video while preserving fallback and auth-aware navigation', () => {
    mockMatchMedia(true);
    useAuthStore.setState({
      sessionUser: {
        id: 'u_1',
        email: 'dev@example.com',
        emailVerified: true,
        username: 'devuser',
        displayName: 'Dev User',
        headline: null,
        bio: null,
        location: null,
        interests: [],
        githubHandle: null,
        githubUrl: null,
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: null,
        avatarPublicId: null,
        openToWork: true,
        visibility: 'PUBLIC',
        githubLinked: false,
        skills: [],
        profileCompletion: { score: 40, completedCount: 4, totalCount: 10, missingFields: [] },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      authReady: true,
    });

    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId('landing-bg-video')).toBeNull();
    expect(screen.getByTestId('landing-fallback-bg')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open Workspace/i }).getAttribute('href')).toBe(
      '/dashboard',
    );
  });
});
