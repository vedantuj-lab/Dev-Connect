import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeveloperDirectoryResponse } from '../../../shared/src/types.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { DeveloperDiscoveryPage } from './DeveloperDiscoveryPage.tsx';

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const mockDirectoryPage1: DeveloperDirectoryResponse = {
  developers: [
    {
      userId: 'dev_elena',
      username: 'elenavance',
      displayName: 'Elena Vance',
      headline: 'Staff Backend Architect',
      location: 'Berlin, Germany',
      avatarUrl: 'https://cdn.example.com/elena.png',
      openToWork: true,
      topSkills: ['PostgreSQL', 'Node.js', 'TypeScript'],
      interests: ['Distributed Systems'],
      featuredProject: {
        id: 'proj_1',
        title: 'PgPool Router',
        slug: 'pgpool-router',
        summary: 'Adaptive transaction pooling service.',
        techStack: ['Go', 'PostgreSQL'],
        featured: true,
      },
      connectionState: 'NONE',
      joinedAt: '2026-11-01T00:00:00.000Z',
    },
  ],
  pagination: {
    page: 1,
    limit: 8,
    totalItems: 10,
    totalPages: 2,
    hasNextPage: true,
    hasPreviousPage: false,
  },
  facets: {
    skills: ['PostgreSQL', 'TypeScript'],
    locations: ['Berlin, Germany'],
    interests: ['Distributed Systems'],
  },
  sort: 'relevance',
};

describe('DeveloperDiscoveryPage UI directory, filters, pagination & states', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ sessionUser: null, firebaseUser: null, profile: null });
  });

  it('renders developer cards with avatar, headline, location, skills, featured project, pagination, and clear-filters reset', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('q=UnmatchedQuery')) {
        return new Response(
          JSON.stringify({
            developers: [],
            pagination: {
              page: 1,
              limit: 8,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
            facets: mockDirectoryPage1.facets,
            sort: 'relevance',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(mockDirectoryPage1), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DeveloperDiscoveryPage />);

    expect(await screen.findByText('Elena Vance')).toBeTruthy();
    expect(screen.getByText('Staff Backend Architect')).toBeTruthy();
    expect(screen.getAllByText('Berlin, Germany').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('PostgreSQL · Node.js · TypeScript')).toBeTruthy();
    expect(screen.getByText('PgPool Router')).toBeTruthy();
    expect(screen.getByText(/Page 1 of 2/i)).toBeTruthy();

    // Debounced search producing empty state + Clear All Filters reset
    const searchInput = screen.getByPlaceholderText(/Search by full name/i);
    fireEvent.change(searchInput, { target: { value: 'UnmatchedQuery' } });

    await waitFor(
      () => {
        expect(screen.getByText('No matching developers found')).toBeTruthy();
      },
      { timeout: 2000 },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear All Filters' }));
    expect(await screen.findByText('Elena Vance')).toBeTruthy();
  });
});
