import {
  Bell,
  BookOpen,
  Compass,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  PenSquare,
  Settings,
  User,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NotificationBellDropdown } from '../components/notifications/NotificationBellDropdown.tsx';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button } from '../components/ui/Button.tsx';
import { logoutV1Session } from '../lib/apiClient.ts';
import { signOutFirebase } from '../lib/firebase.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { useUiStore } from '../stores/useUiStore.ts';

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/notifications', label: 'Notifications', icon: Bell },
    ],
  },
  {
    label: 'Identity',
    items: [
      { to: '/profile', label: 'Developer Profile', icon: User },
      { to: '/profile/edit', label: 'Edit Profile', icon: UserCog },
      { to: '/portfolio', label: 'Project Portfolio', icon: FolderGit2 },
    ],
  },
  {
    label: 'Network',
    items: [
      { to: '/discover', label: 'Developer Discovery', icon: Compass },
      { to: '/connections', label: 'Connections', icon: Users },
    ],
  },
  {
    label: 'Knowledge',
    items: [
      { to: '/blogs', label: 'Technical Blogs', icon: BookOpen },
      { to: '/blogs/new', label: 'Blog Editor', icon: PenSquare },
    ],
  },
  {
    label: 'Account',
    items: [{ to: '/settings', label: 'Account Settings', icon: Settings }],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/profile': 'Developer Profile',
  '/profile/edit': 'Edit Profile',
  '/portfolio': 'Project Portfolio',
  '/discover': 'Developer Discovery',
  '/connections': 'Connections',
  '/blogs': 'Technical Blogs',
  '/blogs/new': 'Blog Editor',
  '/notifications': 'Notifications',
  '/settings': 'Account Settings',
};

function resolvePageTitle(pathname: string): string {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith('/developers/')) return 'Developer Profile';
  if (pathname.startsWith('/projects/')) return 'Project Details';
  if (pathname.startsWith('/blogs/') && pathname.endsWith('/edit')) return 'Edit Article';
  if (pathname.startsWith('/blogs/')) return 'Technical Article';
  return 'Workspace';
}

export function WorkspaceLayout() {
  const { firebaseUser, sessionUser, csrfToken, profile, reset } = useAuthStore();
  const isAuthenticated = Boolean(firebaseUser || sessionUser);
  const {
    mobileNavOpen,
    setMobileNavOpen,
    socketConnected,
    onlineCount,
    unreadNotificationCount,
  } = useUiStore();
  const location = useLocation();
  const navigate = useNavigate();

  const pageTitle = resolvePageTitle(location.pathname);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen, setMobileNavOpen]);

  const handleSignOut = async () => {
    if (sessionUser) {
      try {
        await logoutV1Session(csrfToken);
      } catch {
        // Ensure local state resets cleanly even if cookie expired
      }
    }
    if (firebaseUser) {
      await signOutFirebase();
    }
    reset();
    navigate('/');
  };

  const displayName =
    sessionUser?.displayName || profile?.displayName || firebaseUser?.displayName || 'Developer';
  const subLabel =
    sessionUser?.username
      ? `@${sessionUser.username}`
      : profile?.username
        ? `@${profile.username}`
        : firebaseUser?.email || '';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1020]/95 backdrop-blur-xl border-r border-white/10">
      <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
        <Link
          to="/"
          aria-label="DevConnect Pro"
          className="min-w-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]"
        >
          <BrandMark className="gap-2.5" />
        </Link>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation drawer"
          className="lg:hidden h-10 w-10 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="px-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A1A1AA]/80">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const showUnread = item.to === '/notifications' && unreadNotificationCount > 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/profile' || item.to === '/blogs'}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] touch-manipulation ${
                        isActive
                          ? 'bg-[#111827] text-[#FFFFFF] border border-white/15 shadow-[inset_2px_0_0_#4F8CFF]'
                          : 'text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.05] border border-transparent'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showUnread && (
                      <span className="font-mono text-xs tabular-nums text-[#4F8CFF] shrink-0">
                        {unreadNotificationCount}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3 bg-[#111827]/50">
        <div className="text-xs text-[#A1A1AA] flex items-center justify-between">
          <span>Active network</span>
          <span className="font-mono tabular-nums text-[#FFFFFF]">
            {socketConnected ? `${onlineCount} online` : 'Reconnecting'}
          </span>
        </div>
        {isAuthenticated ? (
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#FFFFFF] truncate">{displayName}</p>
              <p className="text-xs text-[#A1A1AA] truncate">{subLabel}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer touch-manipulation"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <Link to="/login" className="block">
            <Button variant="light" size="sm" className="w-full">
              Sign In
            </Button>
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#000000] text-[#FFFFFF] flex overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 btn-cut-sm focus:bg-[#4F8CFF] focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>

      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation drawer"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div className="w-64 max-w-[85vw] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#0B1020]/85 backdrop-blur-xl px-4 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              className="lg:hidden h-10 w-10 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer shrink-0 touch-manipulation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Link
                to="/dashboard"
                className="text-[#A1A1AA] hover:text-[#FFFFFF] hidden sm:inline whitespace-nowrap transition-colors"
              >
                DevConnect Pro
              </Link>
              <span className="text-[#A1A1AA]/50 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-base font-semibold text-[#FFFFFF] truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {isAuthenticated && <NotificationBellDropdown />}
            <Link to={isAuthenticated ? '/blogs/new' : '/login'}>
              <Button size="sm" variant="light">
                {isAuthenticated ? 'Write Post' : 'Sign In'}
              </Button>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 min-w-0 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 focus:outline-none"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
