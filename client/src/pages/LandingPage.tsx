import { ArrowRight, Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import {
  getConfiguredSocialLinks,
  type SocialLinksInput,
  type SocialPlatform,
} from '../lib/socialLinks.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

export const LANDING_VIDEO_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260717_120352_eb988725-1351-43b3-8095-16e4a1005e3d.mp4';

interface LandingPageProps {
  socialLinksOverride?: SocialLinksInput;
}

function getReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function SocialPlatformIcon({ platform }: { platform: SocialPlatform }) {
  if (platform === 'github') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        className="h-4 w-4 text-[#000000]"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844a9.59 9.59 0 012.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
        />
      </svg>
    );
  }

  if (platform === 'linkedin') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        className="h-4 w-4 text-[#000000]"
        aria-hidden="true"
      >
        <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-4 w-4 text-[#000000]"
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function LandingPage({ socialLinksOverride }: LandingPageProps = {}) {
  const { firebaseUser, sessionUser } = useAuthStore();
  const isAuthenticated = Boolean(firebaseUser || sessionUser);
  const [videoFailed, setVideoFailed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(getReducedMotionPreference);
  const socialLinks = getConfiguredSocialLinks(socialLinksOverride);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const showVideo = !videoFailed && !prefersReducedMotion;

  return (
    <div
      data-testid="landing-outer-container"
      className="w-full min-h-screen lg:h-screen lg:min-h-[720px] bg-[#000000] p-[12px] md:p-[16px] flex flex-col"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 btn-cut-sm focus:bg-[#4F8CFF] focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>

      <section
        aria-label="DevConnect Pro Introduction"
        data-testid="landing-inner-container"
        className="relative flex-1 flex flex-col justify-between rounded-[16px] bg-[#000000] overflow-hidden border border-white/10"
      >
        {/* Premium dark gradient fallback layer (always mounted so initial render is never blocked) */}
        <div
          aria-hidden="true"
          data-testid="landing-fallback-bg"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_75%_20%,rgba(79,140,255,0.22),transparent_60%),radial-gradient(ellipse_60%_50%_at_20%_85%,rgba(139,92,246,0.16),transparent_60%),linear-gradient(180deg,#0B1020_0%,#000000_100%)]"
        />

        {/* Ambient background video (omitted on error or prefers-reduced-motion) */}
        {showVideo && (
          <video
            data-testid="landing-bg-video"
            src={LANDING_VIDEO_URL}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
            onError={() => setVideoFailed(true)}
            style={{ animationDelay: '0.2s' }}
            className="anim-fade pointer-events-none absolute inset-0 h-full w-full object-cover"
          />
        )}

        {/* Subtle black gradient overlay above the video for foreground legibility */}
        <div
          aria-hidden="true"
          data-testid="landing-video-overlay"
          className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-black/75 via-black/45 to-black/85"
        />

        {/* Cinematic Landing Navigation above background video */}
        <header
          data-testid="landing-navbar"
          className="relative z-20 flex items-center justify-between gap-4 px-5 py-4 sm:px-8 sm:py-5 lg:px-12 lg:py-6 shrink-0"
        >
          <Link
            to="/"
            aria-label="DevConnect Pro"
            data-testid="landing-brand-link"
            style={{ animationDelay: '0.1s' }}
            className="anim-stagger shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]"
          >
            <BrandMark />
          </Link>

          {/* Desktop Navigation Actions */}
          <nav
            aria-label="Landing navigation"
            data-testid="landing-nav-actions"
            style={{ animationDelay: '0.2s' }}
            className="anim-stagger hidden md:flex items-center gap-3 shrink-0"
          >
            <Link
              to="/discover"
              className="group inline-flex touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
            >
              <span className="btn-cut-border btn-cut-sm inline-flex items-center justify-center min-h-[40px] sm:min-h-0 sm:h-9 px-4 text-xs font-medium tracking-[0.01em] text-[#FFFFFF] whitespace-nowrap group-active:translate-y-[1px]">
                <span>Explore Developers</span>
              </span>
            </Link>
            <Link
              to="/register"
              className="group inline-flex touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
            >
              <span className="btn-cut btn-cut-sm inline-flex items-center justify-center min-h-[40px] sm:min-h-0 sm:h-9 px-4 text-xs font-semibold tracking-[0.01em] bg-[#FFFFFF] text-[#000000] group-hover:bg-white/90 whitespace-nowrap group-active:translate-y-[1px]">
                Join DevConnect
              </span>
            </Link>
          </nav>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="landing-mobile-nav"
            style={{ animationDelay: '0.2s' }}
            className="anim-stagger md:hidden h-10 w-10 inline-flex items-center justify-center rounded-lg border border-white/15 bg-[#0B1020]/70 backdrop-blur-md text-[#FFFFFF] hover:bg-[#111827]/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer shrink-0 touch-manipulation"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        {/* Accessible Mobile Navigation Drawer */}
        {mobileNavOpen && (
          <nav
            id="landing-mobile-nav"
            aria-label="Mobile landing navigation"
            className="relative z-20 mx-4 sm:mx-8 mb-2 p-4 rounded-xl glass-panel md:hidden flex flex-col gap-3 anim-fade-up"
          >
            <Link
              to="/discover"
              onClick={() => setMobileNavOpen(false)}
              className="group block touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]"
            >
              <span className="btn-cut-border inline-flex items-center justify-center h-10 px-5 text-sm font-medium text-[#FFFFFF] w-full">
                <span>Explore Developers</span>
              </span>
            </Link>
            <Link
              to="/register"
              onClick={() => setMobileNavOpen(false)}
              className="group block touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF]"
            >
              <span className="btn-cut inline-flex items-center justify-center h-10 px-5 text-sm font-semibold bg-[#FFFFFF] text-[#000000] group-hover:bg-white/90 w-full">
                Join DevConnect
              </span>
            </Link>
            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-[#A1A1AA]">
              <Link
                to={isAuthenticated ? '/dashboard' : '/login'}
                onClick={() => setMobileNavOpen(false)}
                className="hover:text-[#FFFFFF] py-1.5 transition-colors"
              >
                {isAuthenticated ? 'Open Workspace' : 'Sign In'}
              </Link>
              <Link
                to="/blogs"
                onClick={() => setMobileNavOpen(false)}
                className="hover:text-[#FFFFFF] py-1.5 transition-colors"
              >
                Technical Blogs
              </Link>
            </div>
          </nav>
        )}

        {/* Foreground Cinematic Hero Composition */}
        <main
          id="main-content"
          tabIndex={-1}
          className="relative z-10 flex-1 flex flex-col justify-between gap-6 sm:gap-8 px-4 py-5 sm:px-8 sm:py-7 lg:px-12 lg:py-8 w-full focus:outline-none"
        >
          {/* Center Hero Stage (clear of top navigation and bottom three-column section) */}
          <div className="relative flex-1 flex flex-col items-center justify-center py-2 sm:py-4">
            {/* Left Decorative Section (Large screens only; positioned clear of central heading and bottom Grid) */}
            <aside
              aria-label="Platform highlights"
              data-testid="landing-left-decorative"
              style={{ animationDelay: '0.4s' }}
              className="anim-stagger hidden lg:flex flex-col gap-3.5 lg:absolute lg:left-0 lg:top-0 2xl:top-1/2 2xl:-translate-y-1/2 max-w-[184px] xl:max-w-[220px] pointer-events-none select-none"
            >
              <div className="space-y-0.5 text-sm font-light leading-relaxed text-[#FFFFFF]/65">
                <p>Discover developers.</p>
                <p>Share your creations.</p>
                <p>Build what comes next.</p>
              </div>

              <div className="flex items-center gap-3 text-[#FFFFFF]/55">
                <div className="flex items-center -space-x-1.5" aria-hidden="true">
                  <span className="h-4 w-4 rounded-full border border-[#FFFFFF]/50" />
                  <span className="h-4 w-4 rounded-full border border-[#FFFFFF]/50" />
                </div>
                <span className="text-xs font-normal tracking-wide text-[#FFFFFF]/60">
                  Connected by Code
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#FFFFFF]/45">01</span>
              </div>
            </aside>

            {/* Centered 3-Line Main Hero Heading */}
            <h1
              data-testid="landing-hero-heading"
              style={{ animationDelay: '0.5s' }}
              className="anim-stagger font-inter font-normal text-[#FFFFFF] text-[clamp(1.75rem,8vw,2rem)] sm:text-[40px] md:text-[48px] lg:text-[60px] xl:text-[72px] leading-[1.08] tracking-[-0.03em] text-center max-w-full [text-shadow:0_4px_28px_rgba(0,0,0,0.72)]"
            >
              <span className="block">Build Your Identity</span>
              <span className="block">Connect Beyond Code</span>
              <span className="block">Grow With DevConnect</span>
            </h1>
          </div>

          {/* Cinematic Three-Column Bottom Section */}
          <section
            aria-label="Platform overview and primary call to action"
            data-testid="landing-bottom-section"
            className="w-full shrink-0 border-t border-white/10 pt-5 lg:pt-6 grid grid-cols-1 lg:grid-cols-3 items-center gap-5 sm:gap-6 lg:gap-8"
          >
            {/* Column 1: Concise Mission Statement */}
            <div
              data-testid="landing-bottom-col-1"
              style={{ animationDelay: '0.7s' }}
              className="anim-stagger justify-self-center lg:justify-self-start text-center lg:text-left max-w-[260px]"
            >
              <p className="text-xs sm:text-sm font-light leading-relaxed text-[#FFFFFF]">
                A professional space where developers showcase their work, exchange knowledge, and
                build meaningful connections.
              </p>
            </div>

            {/* Column 2: Tagline & Large White Octagonal Primary CTA */}
            <div
              data-testid="landing-bottom-col-2"
              style={{ animationDelay: '0.85s' }}
              className="anim-stagger justify-self-center flex flex-col items-center text-center gap-3.5"
            >
              <p className="font-medium text-sm sm:text-base tracking-wide text-[#FFFFFF]">
                Build. Connect. Grow.
              </p>
              <Link
                to="/register"
                data-testid="landing-get-started-link"
                className="group inline-flex touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
              >
                <span className="btn-cut bg-[#FFFFFF] text-[#000000] group-hover:bg-white/90 group-active:scale-[0.98] h-12 px-8 text-base font-semibold tracking-[0.01em] gap-2.5 whitespace-nowrap transition-all duration-200">
                  <span>Get Started</span>
                  <ArrowRight
                    data-testid="landing-get-started-arrow"
                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            </div>

            {/* Column 3: Configured Social Links (or Real Platform Routes when social URLs are unavailable) */}
            <div
              data-testid="landing-bottom-col-3"
              style={{ animationDelay: '1s' }}
              className="anim-stagger justify-self-center lg:justify-self-end flex flex-wrap items-center justify-center lg:justify-end gap-3"
            >
              {socialLinks.length > 0 ? (
                <nav aria-label="Official social profiles" className="flex items-center gap-3">
                  {socialLinks.map((item) => (
                    <a
                      key={item.platform}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={item.ariaLabel}
                      title={item.name}
                      data-testid={`landing-social-${item.platform}`}
                      className="group inline-flex touch-manipulation rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
                    >
                      <span className="btn-cut btn-cut-sm h-10 w-10 bg-[#FFFFFF] text-[#000000] group-hover:bg-white/90 group-hover:-translate-y-0.5 group-active:scale-[0.96] transition-all duration-200">
                        <SocialPlatformIcon platform={item.platform} />
                      </span>
                    </a>
                  ))}
                </nav>
              ) : (
                <nav
                  aria-label="Platform sections"
                  className="flex flex-wrap items-center justify-center lg:justify-end gap-x-5 gap-y-2 text-xs sm:text-sm text-[#A1A1AA]"
                >
                  <Link
                    to={isAuthenticated ? '/dashboard' : '/login'}
                    className="hover:text-[#FFFFFF] py-1.5 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] rounded-sm"
                  >
                    {isAuthenticated ? 'Open Workspace' : 'Sign In'}
                  </Link>
                  <Link
                    to="/blogs"
                    className="hover:text-[#FFFFFF] py-1.5 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] rounded-sm"
                  >
                    Technical Blogs
                  </Link>
                  <Link
                    to="/portfolio"
                    className="hover:text-[#FFFFFF] py-1.5 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] rounded-sm"
                  >
                    Portfolios
                  </Link>
                </nav>
              )}
            </div>
          </section>
        </main>
      </section>
    </div>
  );
}
