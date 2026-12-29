import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button } from '../components/ui/Button.tsx';
import { useAuthStore } from '../stores/useAuthStore.ts';

export function PublicLayout() {
  const { firebaseUser, sessionUser } = useAuthStore();
  const isAuthenticated = Boolean(firebaseUser || sessionUser);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <div className="min-h-screen flex flex-col bg-[#000000] text-[#FFFFFF]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 btn-cut-sm focus:bg-[#4F8CFF] focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B1020]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link
            to="/"
            aria-label="DevConnect Pro"
            className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]"
          >
            <BrandMark />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A1A1AA]"
          >
            <NavLink
              to="/discover"
              className={({ isActive }) =>
                `hover:text-[#FFFFFF] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-[#FFFFFF] underline decoration-[#4F8CFF]' : ''
                }`
              }
            >
              Discover
            </NavLink>
            <NavLink
              to="/blogs"
              className={({ isActive }) =>
                `hover:text-[#FFFFFF] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-[#FFFFFF] underline decoration-[#4F8CFF]' : ''
                }`
              }
            >
              Blogs
            </NavLink>
            <NavLink
              to="/portfolio"
              className={({ isActive }) =>
                `hover:text-[#FFFFFF] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-[#FFFFFF] underline decoration-[#4F8CFF]' : ''
                }`
              }
            >
              Projects
            </NavLink>
            <NavLink
              to={isAuthenticated ? '/profile' : '/login'}
              className={({ isActive }) =>
                `hover:text-[#FFFFFF] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-[#FFFFFF] underline decoration-[#4F8CFF]' : ''
                }`
              }
            >
              {isAuthenticated ? 'Profile' : 'Sign In'}
            </NavLink>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Link to={isAuthenticated ? '/dashboard' : '/register'} className="hidden sm:inline-flex">
              <Button size="sm" variant="light">
                {isAuthenticated ? 'Dashboard' : 'Get Started'}
              </Button>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="public-mobile-nav"
              className="md:hidden h-10 w-10 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="public-mobile-nav"
            aria-label="Mobile navigation"
            className="md:hidden border-t border-white/10 bg-[#0B1020]/95 backdrop-blur-xl px-4 sm:px-6 py-4 space-y-2"
          >
            <div className="flex flex-col gap-1 text-sm font-medium text-[#A1A1AA]">
              <Link
                to="/discover"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-lg hover:bg-white/[0.06] hover:text-[#FFFFFF] transition-colors"
              >
                Discover
              </Link>
              <Link
                to="/blogs"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-lg hover:bg-white/[0.06] hover:text-[#FFFFFF] transition-colors"
              >
                Blogs
              </Link>
              <Link
                to="/portfolio"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-lg hover:bg-white/[0.06] hover:text-[#FFFFFF] transition-colors"
              >
                Projects
              </Link>
              <Link
                to={isAuthenticated ? '/dashboard' : '/login'}
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-lg hover:bg-white/[0.06] hover:text-[#FFFFFF] transition-colors"
              >
                {isAuthenticated ? 'Dashboard' : 'Sign In'}
              </Link>
              <div className="pt-2">
                <Link
                  to={isAuthenticated ? '/profile' : '/register'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block"
                >
                  <Button size="md" variant="light" className="w-full">
                    {isAuthenticated ? 'Open Profile' : 'Get Started'}
                  </Button>
                </Link>
              </div>
            </div>
          </nav>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>

      <footer className="border-t border-white/10 bg-[#000000]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-sm text-[#A1A1AA]">
          <div>
            <p className="font-display font-semibold text-[#FFFFFF]">DevConnect Pro</p>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Build Your Identity. Share Your Knowledge. Grow Your Network.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <Link to="/discover" className="hover:text-[#FFFFFF] transition-colors py-1">
              Discovery
            </Link>
            <Link to="/blogs" className="hover:text-[#FFFFFF] transition-colors py-1">
              Technical Blogs
            </Link>
            <Link to="/portfolio" className="hover:text-[#FFFFFF] transition-colors py-1">
              Portfolios
            </Link>
            <Link to="/register" className="hover:text-[#FFFFFF] transition-colors py-1">
              Register
            </Link>
            <Link to="/login" className="hover:text-[#FFFFFF] transition-colors py-1">
              Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
