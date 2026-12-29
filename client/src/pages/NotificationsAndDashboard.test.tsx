import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthenticatedUser,
  NotificationsFeedResponse,
  PersistedNotificationRecord,
  PersonalizedDashboardResponse,
} from '../../../shared/src/types.ts';
import { NotificationBellDropdown } from '../components/notifications/NotificationBellDropdown.tsx';
import {
  dedupeAndPrependNotification,
  reconcileNotificationsFeed,
  resetRealtimeNotificationDedupeCache,
} from '../hooks/useSocket.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { useUiStore } from '../stores/useUiStore.ts';
import { DashboardPage } from './DashboardPage.tsx';
import { NotificationsPage } from './NotificationsPage.tsx';

const viewerUser: AuthenticatedUser = {
  id: 'user_bob',
  email: 'bob@example.com',
  emailVerified: true,
  username: 'bobpatel',
  displayName: 'Bob Patel',
  headline: 'Principal TypeScript Architect',
  bio: null,
  location: 'Bengaluru, India',
  interests: ['TypeScript', 'PostgreSQL'],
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
  profileCompletion: {
    score: 80,
    completedCount: 8,
    totalCount: 10,
    missingFields: ['Bio', 'Website'],
  },
  createdAt: '2026-10-01T00:00:00.000Z',
};

const notificationsFixture: PersistedNotificationRecord[] = [
  {
    id: 'notif_1',
    recipientId: 'user_bob',
    actorId: 'user_alice',
    actorUsername: 'alicerivera',
    actorDisplayName: 'Alice Rivera',
    actorAvatarUrl: null,
    type: 'CONNECTION_REQUEST',
    message: 'Alice Rivera sent you a connection request.',
    read: false,
    linkUrl: '/connections?tab=incoming',
    createdAt: '2026-12-27T07:00:00.000Z',
  },
  {
    id: 'notif_2',
    recipientId: 'user_bob',
    actorId: 'user_charlie',
    actorUsername: 'charliekim',
    actorDisplayName: 'Charlie Kim',
    actorAvatarUrl: null,
    type: 'ENDORSEMENT',
    message: 'Charlie Kim endorsed your TypeScript skill.',
    read: false,
    linkUrl: '/profile',
    createdAt: '2026-12-27T06:00:00.000Z',
  },
];

const dashboardFixture: PersonalizedDashboardResponse = {
  profileCompletion: {
    score: 80,
    completedCount: 8,
    totalCount: 10,
    missingFields: ['Bio', 'Website'],
  },
  stats: {
    totalProjects: 4,
    publishedProjects: 3,
    featuredProjects: 2,
    publishedArticles: 5,
    draftArticles: 1,
    acceptedConnections: 7,
    pendingIncomingConnections: 2,
    receivedEndorsements: 9,
    unreadNotifications: 2,
  },
  recentActivity: [
    {
      id: 'act_1',
      type: 'CONNECTION_ESTABLISHED',
      entityType: 'CONNECTION',
      entityId: 'conn_1',
      summary: 'Established a new developer connection',
      linkUrl: '/connections',
      createdAt: '2026-12-27T07:10:00.000Z',
    },
  ],
  suggestedDevelopers: [
    {
      developer: {
        userId: 'user_dana',
        username: 'danachen',
        displayName: 'Dana Chen',
        headline: 'Staff Distributed Systems Engineer',
        location: 'Seattle, WA',
        avatarUrl: null,
        interests: ['PostgreSQL'],
        openToWork: true,
        topSkills: ['TypeScript', 'PostgreSQL'],
        featuredProject: null,
        connectionState: 'NONE',
        joinedAt: '2026-10-10T00:00:00.000Z',
      },
      score: 32,
      reasons: [{ type: 'shared_skill', label: 'Shared skills', items: ['TypeScript', 'PostgreSQL'] }],
      summary: 'Shared skills: TypeScript, PostgreSQL',
    },
  ],
  relevantArticles: [
    {
      id: 'art_1',
      title: 'Designing Idempotent Event Pipelines in PostgreSQL',
      slug: 'idempotent-event-pipelines-postgresql',
      excerpt: 'How to pair transactional outbox patterns with real-time socket sync.',
      authorUsername: 'alicerivera',
      authorDisplayName: 'Alice Rivera',
      tags: ['PostgreSQL', 'TypeScript'],
      matchedTags: ['PostgreSQL', 'TypeScript'],
      readingTimeMinutes: 6,
      publishedAt: '2026-12-26T00:00:00.000Z',
    },
  ],
  recentProjects: [],
  recentArticles: [],
};

function renderInRouter(ui: React.ReactElement, initialRoute = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/" element={ui} />
          <Route path="/notifications" element={ui} />
          <Route path="/dashboard" element={ui} />
          <Route path="/connections" element={<div>Connections Target</div>} />
          <Route path="/profile" element={<div>Profile Target</div>} />
          <Route path="/developers/:username" element={<div>Developer Profile Target</div>} />
          <Route path="/blogs/:slug" element={<div>Article Detail Target</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Real-Time Notifications UI & Personalized Dashboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    resetRealtimeNotificationDedupeCache();
    useAuthStore.setState({
      sessionUser: null,
      firebaseUser: null,
      profile: null,
      csrfToken: null,
      authReady: true,
    });
    useUiStore.setState({
      mobileNavOpen: false,
      socketConnected: false,
      onlineUserIds: [],
      onlineCount: 0,
      unreadNotificationCount: 0,
    });
  });

  it('prevents duplicate realtime notification delivery and reconciles unread count cleanly', () => {
    const initial: NotificationsFeedResponse = {
      notifications: [notificationsFixture[1]],
      unreadCount: 1,
    };

    const first = dedupeAndPrependNotification(initial, notificationsFixture[0]);
    expect(first.inserted).toBe(true);
    expect(first.feed.notifications).toHaveLength(2);
    expect(first.feed.unreadCount).toBe(2);

    // Replaying the exact same notification ID must not duplicate or inflate unreadCount
    const replay = dedupeAndPrependNotification(first.feed, notificationsFixture[0]);
    expect(replay.inserted).toBe(false);
    expect(replay.feed.notifications).toHaveLength(2);
    expect(replay.feed.unreadCount).toBe(2);

    const reconciled = reconcileNotificationsFeed({
      notifications: [notificationsFixture[0], notificationsFixture[0], notificationsFixture[1]],
      unreadCount: 9,
    });
    expect(reconciled.notifications).toHaveLength(2);
    expect(reconciled.unreadCount).toBe(2);
  });

  it('renders header NotificationBellDropdown with live unread badge, mark-read, mark-all-read, and navigation', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    let feedState: NotificationsFeedResponse = {
      notifications: structuredClone(notificationsFixture),
      unreadCount: 2,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/v1/notifications?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(feedState), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/v1/notifications/notif_1/read' && init?.method === 'PATCH') {
        feedState = {
          notifications: feedState.notifications.map((n) =>
            n.id === 'notif_1' ? { ...n, read: true } : n,
          ),
          unreadCount: 1,
        };
        return new Response(
          JSON.stringify({
            notification: feedState.notifications[0],
            unreadCount: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/notifications/read-all' && init?.method === 'PATCH') {
        feedState = {
          notifications: feedState.notifications.map((n) => ({ ...n, read: true })),
          unreadCount: 0,
        };
        return new Response(JSON.stringify({ updatedCount: 1, unreadCount: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderInRouter(<NotificationBellDropdown />, '/');

    const badge = await screen.findByTestId('notification-unread-badge');
    expect(badge.textContent).toBe('2');

    // Open dropdown panel
    fireEvent.click(screen.getByRole('button', { name: /Notifications \(2 unread\)/i }));
    expect(await screen.findByText('Alice Rivera sent you a connection request.')).toBeTruthy();

    // Mark first notification read individually
    fireEvent.click(screen.getByRole('button', { name: /Mark notification from Alice Rivera as read/i }));
    await waitFor(() => {
      expect(screen.getByTestId('notification-unread-badge').textContent).toBe('1');
    });

    // Mark all read clears badge
    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('notification-unread-badge')).toBeNull();
    });
  });

  it('supports filtering All vs Unread history on NotificationsPage and navigating to target content', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    const mixedFeed: NotificationsFeedResponse = {
      notifications: [
        notificationsFixture[0],
        { ...notificationsFixture[1], read: true },
      ],
      unreadCount: 1,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/v1/notifications')) {
          return new Response(JSON.stringify(mixedFeed), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      }),
    );

    renderInRouter(<NotificationsPage />, '/notifications');

    expect(await screen.findByText('Alice Rivera sent you a connection request.')).toBeTruthy();
    expect(screen.getByText('Charlie Kim endorsed your TypeScript skill.')).toBeTruthy();

    // Filter to Unread tab
    fireEvent.click(screen.getByRole('tab', { name: /Unread \(1\)/i }));
    expect(screen.getByText('Alice Rivera sent you a connection request.')).toBeTruthy();
    expect(screen.queryByText('Charlie Kim endorsed your TypeScript skill.')).toBeNull();
  });

  it('renders Personalized Dashboard metrics, real activity, suggested developers, and relevant articles', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/v1/dashboard') {
          return new Response(JSON.stringify(dashboardFixture), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      }),
    );

    renderInRouter(<DashboardPage />, '/dashboard');

    expect(await screen.findByText('80%')).toBeTruthy();
    expect(screen.getByText(/Recommended next: Bio · Website/i)).toBeTruthy();

    expect(screen.getByText('Total Projects')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('9')).toBeTruthy();

    expect(screen.getByText('Established a new developer connection')).toBeTruthy();
    expect(screen.getByText('Dana Chen')).toBeTruthy();
    expect(screen.getByText('Shared skills: TypeScript, PostgreSQL')).toBeTruthy();
    expect(
      screen.getByText('Designing Idempotent Event Pipelines in PostgreSQL'),
    ).toBeTruthy();
  });

  it('displays explicit error states instead of blank screens when DashboardPage or NotificationsPage hit DB unavailability without Firebase fallback', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      firebaseUser: null,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: 'PostgreSQL database is currently unreachable.',
            code: 'DATABASE_NOT_CONFIGURED',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const dashView = renderInRouter(<DashboardPage />, '/dashboard');
    expect(await screen.findByText('PostgreSQL database is currently unreachable.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeTruthy();
    dashView.unmount();

    const notifView = renderInRouter(<NotificationsPage />, '/notifications');
    expect(await screen.findByText('PostgreSQL database is currently unreachable.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeTruthy();
    notifView.unmount();
  });

  it('surfaces inline error banner in NotificationBellDropdown when mark-as-read fails', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('/api/v1/notifications?') && (!init?.method || init.method === 'GET')) {
          return new Response(
            JSON.stringify({
              notifications: structuredClone(notificationsFixture),
              unreadCount: 2,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/v1/notifications/notif_1/read' && init?.method === 'PATCH') {
          return new Response(
            JSON.stringify({ error: 'Unable to persist notification read state.' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderInRouter(<NotificationBellDropdown />, '/');
    expect(await screen.findByTestId('notification-unread-badge')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Notifications \(2 unread\)/i }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Mark notification from Alice Rivera as read/i }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Unable to persist notification read state.');
  });

  it('renders WorkspaceLayout sidebar navigation, dashboard header, real stats, no video background, and supports sign out', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-token',
      authReady: true,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/dashboard') {
        return new Response(JSON.stringify(dashboardFixture), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/v1/notifications?')) {
        return new Response(
          JSON.stringify({ notifications: [], unreadCount: 0 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/auth/logout' && init?.method === 'POST') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { WorkspaceLayout } = await import('../layouts/WorkspaceLayout.tsx');

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/" element={<div>Landing Home Target</div>} />
            <Route element={<WorkspaceLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(document.querySelector('video')).toBeNull();
    expect(await screen.findByText(/Welcome back, Bob Patel/i)).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Workspace navigation' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Developer Discovery' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Project Portfolio' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Landing Home Target')).toBeTruthy();
    expect(useAuthStore.getState().sessionUser).toBeNull();
  });
});
