import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthenticatedUser,
  ConnectionsOverviewResponse,
  FullDeveloperProfile,
} from '../../../shared/src/types.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { ConnectionsPage } from './ConnectionsPage.tsx';
import { DeveloperProfilePage } from './DeveloperProfilePage.tsx';

function renderWithProviders(ui: React.ReactElement, route = '/connections') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/connections" element={ui} />
          <Route path="/developers/:uid" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const viewerUser: AuthenticatedUser = {
  id: 'user_alice',
  email: 'alice@example.com',
  emailVerified: true,
  username: 'alicerivera',
  displayName: 'Alice Rivera',
  headline: 'Distributed Systems Engineer',
  bio: null,
  location: 'Austin, TX',
  interests: ['Go', 'TypeScript'],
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

const overviewFixture: ConnectionsOverviewResponse = {
  accepted: [
    {
      id: 'conn_1',
      requesterId: 'user_alice',
      recipientId: 'user_bob',
      status: 'ACCEPTED',
      direction: 'OUTGOING',
      peer: {
        userId: 'user_bob',
        username: 'bobpatel',
        displayName: 'Bob Patel',
        headline: 'Principal TypeScript Architect',
        location: 'Bengaluru, India',
        avatarUrl: null,
        topSkills: ['TypeScript', 'PostgreSQL'],
      },
      mutualConnections: [
        {
          id: 'conn_m1',
          userId: 'user_charlie',
          username: 'charliekim',
          displayName: 'Charlie Kim',
          headline: 'Infrastructure Lead',
          avatarUrl: null,
        },
      ],
      mutualCount: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    },
  ],
  incoming: [
    {
      id: 'conn_2',
      requesterId: 'user_dana',
      recipientId: 'user_alice',
      status: 'PENDING',
      direction: 'INCOMING',
      peer: {
        userId: 'user_dana',
        username: 'danachen',
        displayName: 'Dana Chen',
        headline: 'Staff Security Engineer',
        location: 'Seattle, WA',
        avatarUrl: null,
        topSkills: ['Rust', 'Security'],
      },
      mutualConnections: [],
      mutualCount: 0,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ],
  sent: [
    {
      id: 'conn_3',
      requesterId: 'user_alice',
      recipientId: 'user_evan',
      status: 'PENDING',
      direction: 'OUTGOING',
      peer: {
        userId: 'user_evan',
        username: 'evanwu',
        displayName: 'Evan Wu',
        headline: 'Platform Engineer',
        location: 'Toronto, Canada',
        avatarUrl: null,
        topSkills: ['Kubernetes'],
      },
      mutualConnections: [],
      mutualCount: 0,
      createdAt: '2026-12-12T00:00:00.000Z',
      updatedAt: '2026-12-12T00:00:00.000Z',
    },
  ],
};

describe('ConnectionsPage & Profile Endorsements UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.setState({
      sessionUser: null,
      firebaseUser: null,
      profile: null,
      csrfToken: null,
      authReady: true,
    });
  });

  it('displays accepted, incoming, and sent tabs with mutual connections and handles accept action', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-test-token',
      authReady: true,
    });

    let currentOverview: ConnectionsOverviewResponse = structuredClone(overviewFixture);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/connections' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(currentOverview), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/v1/connections/conn_2/accept' && init?.method === 'PATCH') {
        const acceptedItem = {
          ...overviewFixture.incoming[0],
          status: 'ACCEPTED' as const,
        };
        currentOverview = {
          ...currentOverview,
          accepted: [acceptedItem, ...currentOverview.accepted],
          incoming: [],
        };
        return new Response(JSON.stringify({ connection: acceptedItem }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ConnectionsPage />, '/connections');

    // Accepted peer + mutual connection visible
    expect(await screen.findByText('Bob Patel')).toBeTruthy();
    expect(screen.getByText(/1 mutual connection/i)).toBeTruthy();
    expect(screen.getByText('Charlie Kim')).toBeTruthy();

    // Switch to Incoming tab and accept Dana Chen
    fireEvent.click(screen.getByRole('tab', { name: /Incoming \(1\)/i }));
    expect(await screen.findByText('Dana Chen')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Accept$/i }));

    expect(await screen.findByText('Connected with Dana Chen.')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Connected \(2\)/i })).toBeTruthy();
    });

    // Switch to Sent tab
    fireEvent.click(screen.getByRole('tab', { name: /Sent \(1\)/i }));
    expect(await screen.findByText('Evan Wu')).toBeTruthy();
  });

  it('supports endorsing and removing an endorsement on a connected peer developer profile', async () => {
    useAuthStore.setState({
      sessionUser: viewerUser,
      csrfToken: 'csrf-test-token',
      authReady: true,
    });

    let profileState: FullDeveloperProfile = {
      id: 'user_bob',
      userId: 'user_bob',
      username: 'bobpatel',
      displayName: 'Bob Patel',
      headline: 'Principal TypeScript Architect',
      bio: 'Building resilient distributed services.',
      location: 'Bengaluru, India',
      interests: ['TypeScript'],
      githubHandle: null,
      githubUrl: null,
      linkedinUrl: null,
      websiteUrl: null,
      avatarUrl: null,
      avatarPublicId: null,
      openToWork: false,
      visibility: 'PUBLIC',
      skills: [
        {
          id: 'us_ts',
          skillId: 'skill_ts',
          name: 'TypeScript',
          slug: 'typescript',
          category: 'Languages',
          proficiency: 5,
          endorsementCount: 0,
        },
      ],
      featuredProjects: [],
      projects: [],
      publishedArticles: [],
      connections: [
        {
          id: 'conn_1',
          userId: 'user_alice',
          username: 'alicerivera',
          displayName: 'Alice Rivera',
          headline: 'Distributed Systems Engineer',
          avatarUrl: null,
        },
      ],
      endorsements: [],
      connectionState: 'ACCEPTED',
      connectionId: 'conn_1',
      mutualConnections: [
        {
          id: 'conn_m1',
          userId: 'user_charlie',
          username: 'charliekim',
          displayName: 'Charlie Kim',
          headline: 'Infrastructure Lead',
          avatarUrl: null,
        },
      ],
      profileCompletion: {
        score: 90,
        completedCount: 9,
        totalCount: 10,
        missingFields: ['Website'],
      },
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/v1/profiles/bobpatel') {
        return new Response(JSON.stringify({ profile: profileState }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/v1/endorsements' && init?.method === 'POST') {
        const endorsement = {
          id: 'end_1',
          endorserId: 'user_alice',
          endorserUsername: 'alicerivera',
          endorserDisplayName: 'Alice Rivera',
          skillId: 'skill_ts',
          skillName: 'TypeScript',
          note: 'Great static typing discipline',
          createdAt: '2026-12-27T00:00:00.000Z',
        };
        profileState = {
          ...profileState,
          skills: [{ ...profileState.skills[0], endorsementCount: 1 }],
          endorsements: [endorsement],
        };
        return new Response(JSON.stringify({ endorsement, endorsementCount: 1 }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/v1/endorsements/end_1' && init?.method === 'DELETE') {
        profileState = {
          ...profileState,
          skills: [{ ...profileState.skills[0], endorsementCount: 0 }],
          endorsements: [],
        };
        return new Response(
          JSON.stringify({
            ok: true,
            id: 'end_1',
            recipientId: 'user_bob',
            skillId: 'skill_ts',
            endorsementCount: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DeveloperProfilePage />, '/developers/bobpatel');

    expect(await screen.findByText('Bob Patel')).toBeTruthy();
    expect(screen.getByText('Mutual Connections (1)')).toBeTruthy();
    expect(screen.getByText('Charlie Kim')).toBeTruthy();
    expect(screen.getByText('0 endorsements')).toBeTruthy();

    // Open Endorse dialog and submit
    fireEvent.click(screen.getByRole('button', { name: /^Endorse$/i }));
    const noteInput = await screen.findByLabelText(/Optional Context Note/i);
    fireEvent.change(noteInput, { target: { value: 'Great static typing discipline' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Endorsement/i }));

    expect(await screen.findByText('Endorsed Bob Patel for TypeScript.')).toBeTruthy();
    expect(await screen.findByText('1 endorsement')).toBeTruthy();

    // Remove own endorsement
    fireEvent.click(screen.getByRole('button', { name: /Endorsed · Remove/i }));
    expect(await screen.findByText('Your skill endorsement has been removed.')).toBeTruthy();
    expect(await screen.findByText('0 endorsements')).toBeTruthy();
  });
});
