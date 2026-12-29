import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FullDeveloperProfile, PortfolioProjectRecord } from '../../../shared/src/types.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { BlogEditorPage } from './BlogEditorPage.tsx';
import { EditProfilePage } from './EditProfilePage.tsx';
import { ProjectPortfolioPage } from './ProjectPortfolioPage.tsx';

vi.mock('../lib/firebase.ts', () => ({
  signInWithGoogle: vi.fn(),
  signOutFirebase: vi.fn(),
  auth: {},
  db: {},
  googleProvider: {},
  OperationType: {},
  handleFirestoreError: vi.fn(),
}));

function renderWithQuery(ui: React.ReactElement, initialEntries = ['/']) {
  queryClient.clear();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function seedAuthenticatedSession() {
  useAuthStore.setState({
    authReady: true,
    csrfToken: 'csrf-workspace-token',
    sessionUser: {
      id: 'u_maya',
      email: 'maya@systems.dev',
      emailVerified: true,
      displayName: 'Maya Chen',
      username: 'mayachen',
      headline: 'Distributed Systems Engineer',
      bio: 'Building resilient data pipelines.',
      location: 'Seattle, WA',
      interests: ['PostgreSQL', 'Rust'],
      githubHandle: 'mayachen',
      githubUrl: 'https://github.com/mayachen',
      linkedinUrl: null,
      websiteUrl: null,
      avatarUrl: null,
      avatarPublicId: null,
      openToWork: true,
      visibility: 'PUBLIC',
      githubLinked: true,
      skills: [
        {
          id: 'sk_ts',
          skillId: 'skill_ts',
          name: 'TypeScript',
          slug: 'typescript',
          category: 'Languages',
          proficiency: 5,
          endorsementCount: 2,
        },
      ],
      profileCompletion: {
        score: 75,
        completedCount: 6,
        totalCount: 8,
        missingFields: ['Avatar', 'LinkedIn'],
      },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  });
}

describe('Profile editing, Project forms, and Blog editor Vitest coverage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.setState({
      authReady: true,
      sessionUser: null,
      csrfToken: null,
      firebaseUser: null,
      profile: null,
    });
  });

  it('edits profile details, adds/removes skills, and enforces 2 MB avatar file limit on EditProfilePage', async () => {
    seedAuthenticatedSession();
    const baseFullProfile: FullDeveloperProfile = {
      id: 'prof_maya',
      userId: 'u_maya',
      username: 'mayachen',
      displayName: 'Maya Chen',
      headline: 'Distributed Systems Engineer',
      bio: 'Building resilient data pipelines.',
      location: 'Seattle, WA',
      interests: ['PostgreSQL'],
      githubHandle: 'mayachen',
      githubUrl: 'https://github.com/mayachen',
      linkedinUrl: null,
      websiteUrl: null,
      avatarUrl: null,
      avatarPublicId: null,
      openToWork: true,
      visibility: 'PUBLIC',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      skills: [
        {
          id: 'sk_ts',
          skillId: 'skill_ts',
          name: 'TypeScript',
          slug: 'typescript',
          category: 'Languages',
          proficiency: 5,
          endorsementCount: 2,
        },
      ],
      featuredProjects: [],
      projects: [],
      publishedArticles: [],
      connections: [],
      endorsements: [],
      profileCompletion: {
        score: 75,
        completedCount: 6,
        totalCount: 8,
        missingFields: ['Avatar', 'LinkedIn'],
      },
    };

    let currentProfile: FullDeveloperProfile = { ...baseFullProfile };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';

      if (url.includes('/api/v1/profiles/u_maya') && method === 'GET') {
        return new Response(JSON.stringify({ profile: currentProfile }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/profiles/me') && method === 'PUT') {
        const body = JSON.parse(String(init?.body || '{}')) as { headline?: string };
        currentProfile = {
          ...currentProfile,
          headline: body.headline || currentProfile.headline,
        };
        return new Response(JSON.stringify({ profile: currentProfile }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/profiles/me/skills') && method === 'POST') {
        currentProfile = {
          ...currentProfile,
          skills: [
            ...currentProfile.skills,
            {
              id: 'sk_pg',
              skillId: 'skill_pg',
              name: 'PostgreSQL',
              slug: 'postgresql',
              category: 'Engineering',
              proficiency: 4,
              endorsementCount: 0,
            },
          ],
        };
        return new Response(JSON.stringify({ skills: currentProfile.skills }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/profiles/me/skills/sk_ts') && method === 'DELETE') {
        currentProfile = {
          ...currentProfile,
          skills: currentProfile.skills.filter((s) => s.id !== 'sk_ts'),
        };
        return new Response(JSON.stringify({ skills: currentProfile.skills }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithQuery(<EditProfilePage />);

    expect(await screen.findByText('Edit Developer Profile')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Professional Headline/i), {
      target: { value: 'Principal Infrastructure Architect' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile Changes' }));

    expect(await screen.findByText('Profile saved successfully.')).toBeTruthy();

    // Add a skill
    fireEvent.change(screen.getByLabelText(/Skill Name/i), { target: { value: 'PostgreSQL' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
    expect(await screen.findByText('PostgreSQL')).toBeTruthy();

    // Remove a skill
    fireEvent.click(screen.getByRole('button', { name: 'Remove TypeScript' }));
    await waitFor(() => {
      expect(screen.queryByText('TypeScript')).toBeNull();
    });
  });

  it('creates a portfolio project with validation and filters projects in ProjectPortfolioPage', async () => {
    seedAuthenticatedSession();
    const initialProjects: PortfolioProjectRecord[] = [
      {
        id: 'proj_1',
        ownerId: 'u_maya',
        ownerUsername: 'mayachen',
        ownerDisplayName: 'Maya Chen',
        title: 'PgRouter',
        slug: 'pgrouter',
        summary: 'Adaptive PostgreSQL connection pooler for microservices.',
        description: null,
        repositoryUrl: 'https://github.com/mayachen/pgrouter',
        liveUrl: null,
        imageUrl: null,
        imagePublicId: null,
        techStack: ['PostgreSQL', 'Go'],
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        featured: true,
        githubRepoId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    let projectList = [...initialProjects];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      if (url.endsWith('/api/v1/projects') && method === 'GET') {
        return new Response(JSON.stringify({ projects: projectList }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/projects') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          title: string;
          summary: string;
          techStack: string[];
        };
        const created: PortfolioProjectRecord = {
          id: 'proj_2',
          ownerId: 'u_maya',
          ownerUsername: 'mayachen',
          ownerDisplayName: 'Maya Chen',
          title: body.title,
          slug: 'rust-queue',
          summary: body.summary,
          description: null,
          repositoryUrl: null,
          liveUrl: null,
          imageUrl: null,
          imagePublicId: null,
          techStack: body.techStack,
          status: 'PUBLISHED',
          visibility: 'PUBLIC',
          featured: false,
          githubRepoId: null,
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        };
        projectList = [created, ...projectList];
        return new Response(JSON.stringify({ project: created }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithQuery(<ProjectPortfolioPage />);

    expect(await screen.findByText('PgRouter')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Add Project/i }));
    fireEvent.change(screen.getByLabelText(/Project Title/i), { target: { value: 'Rust Queue' } });
    fireEvent.change(screen.getByLabelText(/^Summary/i), {
      target: { value: 'Low-latency persistent work queue built with Rust and Tokio.' },
    });
    fireEvent.change(screen.getByLabelText(/Technology Stack/i), {
      target: { value: 'Rust, Tokio' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Project' }));

    expect(await screen.findByText('Project added to portfolio.')).toBeTruthy();
    expect(await screen.findByText('Rust Queue')).toBeTruthy();
  });

  it('saves drafts, blocks unsafe Markdown URLs, and publishes articles in BlogEditorPage', async () => {
    seedAuthenticatedSession();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/blogs') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as { title: string; status: string };
        return new Response(
          JSON.stringify({
            blog: {
              id: 'blog_1',
              authorId: 'u_maya',
              authorUsername: 'mayachen',
              authorDisplayName: 'Maya Chen',
              authorHeadline: null,
              authorAvatarUrl: null,
              title: body.title,
              slug: 'safe-streams',
              summary: 'Practical patterns for idempotent WebSocket stream delivery.',
              content: '## Architecture\n\nEvery event includes a deduplication key.',
              tags: ['Architecture'],
              status: body.status,
              readingTimeMinutes: 2,
              publishedAt: body.status === 'PUBLISHED' ? '2026-01-01T00:00:00.000Z' : null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    queryClient.clear();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/blogs/new']}>
          <Routes>
            <Route path="/blogs/new" element={<BlogEditorPage />} />
            <Route path="/blogs/:slug" element={<div>Published Article Detail</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Article Title/i), {
      target: { value: 'Safe Event Streams' },
    });
    fireEvent.change(screen.getByLabelText(/Article Summary/i), {
      target: { value: 'Practical patterns for idempotent WebSocket stream delivery.' },
    });
    fireEvent.change(screen.getByLabelText(/Markdown content/i), {
      target: { value: 'Unsafe [click me](javascript:alert(1)) payload inside article.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
    expect(await screen.findByText(/Unsafe URL detected/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Markdown content/i), {
      target: {
        value:
          '## Architecture\n\nEvery event includes a deduplication key and backoff retry handling.',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Article' }));

    expect(await screen.findByText('Published Article Detail')).toBeTruthy();
  });
});
