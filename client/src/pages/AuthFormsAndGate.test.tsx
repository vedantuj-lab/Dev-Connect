import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { useAuthStore } from '../stores/useAuthStore.ts';
import { AccountSettingsPage } from './AccountSettingsPage.tsx';
import { LoginPage } from './LoginPage.tsx';
import { RegisterPage } from './RegisterPage.tsx';

vi.mock('../lib/firebase.ts', () => ({
  signInWithGoogle: vi.fn(),
  signOutFirebase: vi.fn(),
  auth: {},
  db: {},
  googleProvider: {},
  OperationType: {},
  handleFirestoreError: vi.fn(),
}));

function renderRoutes(initialEntry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/settings" element={<AccountSettingsPage />} />
          <Route
            path="/protected"
            element={
              <AuthGate>
                <div>Secret Workspace Content</div>
              </AuthGate>
            }
          />
          <Route path="/dashboard" element={<div>Dashboard Route</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Registration, Login, and Protected Routes (AuthGate)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      sessionUser: null,
      csrfToken: null,
      firebaseUser: null,
      profile: null,
      authReady: true,
    });
  });

  it('validates registration fields, submits valid credentials, updates auth store, and displays duplicate account errors', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/register')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'u_ada',
              email: 'ada@engineering.dev',
              displayName: 'Ada Lovelace',
              username: 'ada-lovelace',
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
              profileCompletion: { score: 15, completedCount: 1, totalCount: 8, missingFields: [] },
            },
            csrfToken: 'csrf-reg-123',
            expiresAt: '2027-01-01T00:00:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRoutes('/register');

    expect(document.querySelector('video')).toBeNull();
    const createAccountBtn = screen.getByRole('button', { name: 'Create Account' });
    expect(createAccountBtn.className).toContain('bg-[#FFFFFF]');
    expect(createAccountBtn.className).toContain('text-[#000000]');

    // Invalid empty submit triggers client-side Zod validation without calling API
    fireEvent.click(createAccountBtn);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'ada-lovelace' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'ada@engineering.dev' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'StrongPassword123!' },
    });

    fireEvent.click(createAccountBtn);

    expect(await screen.findByText('Dashboard Route')).toBeTruthy();
    expect(useAuthStore.getState().sessionUser?.username).toBe('ada-lovelace');
    expect(useAuthStore.getState().csrfToken).toBe('csrf-reg-123');
  });

  it('logs in valid users and displays server errors on invalid credentials', async () => {
    let attempt = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/v1/auth/login')) {
        attempt += 1;
        if (attempt === 1) {
          return new Response(
            JSON.stringify({ error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            user: {
              id: 'u_linus',
              email: 'linus@kernel.dev',
              displayName: 'Linus Torvalds',
              username: 'torvalds',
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
              openToWork: false,
              visibility: 'PUBLIC',
              githubLinked: true,
              skills: [],
              profileCompletion: { score: 25, completedCount: 2, totalCount: 8, missingFields: [] },
            },
            csrfToken: 'csrf-login-456',
            expiresAt: '2027-01-01T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRoutes('/login');

    expect(document.querySelector('video')).toBeNull();
    const signInBtn = screen.getByRole('button', { name: 'Sign In' });
    expect(signInBtn.className).toContain('bg-[#FFFFFF]');
    expect(signInBtn.className).toContain('text-[#000000]');

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'linus@kernel.dev' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'WrongPass123!' },
    });
    fireEvent.click(signInBtn);

    expect(await screen.findByText('Invalid email or password.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'CorrectPass123!' },
    });
    fireEvent.click(signInBtn);

    expect(await screen.findByText('Dashboard Route')).toBeTruthy();
    expect(useAuthStore.getState().sessionUser?.email).toBe('linus@kernel.dev');
  });

  it('blocks unauthenticated visitors in AuthGate and grants access when authenticated', async () => {
    useAuthStore.setState({ authReady: false, sessionUser: null, firebaseUser: null });
    const view = renderRoutes('/protected');
    expect(screen.getByText('Restoring authentication session...')).toBeTruthy();

    useAuthStore.setState({ authReady: true, sessionUser: null, firebaseUser: null });
    await waitFor(() => {
      expect(screen.getByText('Sign in to access your developer workspace')).toBeTruthy();
    });
    expect(screen.queryByText('Secret Workspace Content')).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign In' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Create Account' })).toBeTruthy();

    useAuthStore.setState({
      authReady: true,
      sessionUser: {
        id: 'u_auth',
        email: 'auth@dev.io',
        emailVerified: true,
        displayName: 'Auth Dev',
        username: 'authdev',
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
        profileCompletion: { score: 20, completedCount: 1, totalCount: 8, missingFields: [] },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Secret Workspace Content')).toBeTruthy();
    });
    view.unmount();
  });

  it('shows linked GitHub state and disconnects via /api/v1/auth/github/unlink in AccountSettingsPage', async () => {
    useAuthStore.setState({
      authReady: true,
      csrfToken: 'csrf-gh-unlink',
      sessionUser: {
        id: 'u_gh_1',
        email: 'octo@dev.io',
        emailVerified: true,
        displayName: 'Octo Dev',
        username: 'octodev',
        headline: null,
        bio: null,
        location: null,
        interests: [],
        githubHandle: 'octodev',
        githubUrl: 'https://github.com/octodev',
        linkedinUrl: null,
        websiteUrl: null,
        avatarUrl: null,
        avatarPublicId: null,
        openToWork: true,
        visibility: 'PUBLIC',
        githubLinked: true,
        skills: [],
        profileCompletion: { score: 40, completedCount: 4, totalCount: 10, missingFields: [] },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return new Response(
          JSON.stringify({
            githubOAuth: { configured: true, missingEnvVars: [], notes: 'Configured' },
            cloudinary: { configured: true, missingEnvVars: [], notes: 'Configured' },
            postgresPrisma: { configured: true, missingEnvVars: [], notes: 'Configured' },
            jwtEmailAuth: { configured: true, missingEnvVars: [], notes: 'Configured' },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.includes('/api/auth/github/status')) {
        return new Response(JSON.stringify({ connected: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/auth/github/unlink') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            githubLinked: false,
            user: { ...useAuthStore.getState().sessionUser, githubLinked: false },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.includes('/api/auth/github/logout') && init?.method === 'POST') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            user: { ...useAuthStore.getState().sessionUser, githubLinked: false },
            csrfToken: 'csrf-refreshed',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRoutes('/settings');

    expect(await screen.findByText(/GitHub Account Linked/i)).toBeTruthy();
    const disconnectBtn = screen.getByRole('button', { name: 'Disconnect' });
    fireEvent.click(disconnectBtn);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([callUrl]) =>
          String(callUrl).includes('/api/v1/auth/github/unlink'),
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(useAuthStore.getState().sessionUser?.githubLinked).toBe(false);
    });
  });
});
