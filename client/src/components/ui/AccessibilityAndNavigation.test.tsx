import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../shared/src/types.ts';
import { PublicLayout } from '../../layouts/PublicLayout.tsx';
import { queryClient } from '../../lib/queryClient.ts';
import { useAuthStore } from '../../stores/useAuthStore.ts';
import { Dialog } from './Dialog.tsx';
import { Input, Select } from './Input.tsx';
import { SuccessBanner } from './StateViews.tsx';

const mockSessionUser: AuthenticatedUser = {
  id: 'user_alice',
  email: 'alice@example.com',
  emailVerified: true,
  username: 'alicerivera',
  displayName: 'Alice Rivera',
  headline: 'Distributed Systems Engineer',
  bio: null,
  location: 'Austin, TX',
  interests: ['TypeScript'],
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
    score: 70,
    completedCount: 7,
    totalCount: 10,
    missingFields: ['Bio'],
  },
  createdAt: '2026-10-01T00:00:00.000Z',
};

describe('UI Primitives, Accessibility & Navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    document.body.style.overflow = '';
    useAuthStore.setState({
      sessionUser: null,
      firebaseUser: null,
      profile: null,
      csrfToken: null,
      authReady: true,
    });
  });

  it('provides a skip-to-content link and reflects PostgreSQL session auth in PublicLayout mobile nav', () => {
    useAuthStore.setState({
      sessionUser: mockSessionUser,
      authReady: true,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<div>Landing Body</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const skipLink = screen.getByRole('link', { name: /Skip to main content/i });
    expect(skipLink.getAttribute('href')).toBe('#main-content');
    expect(document.getElementById('main-content')).toBeTruthy();

    const menuButton = screen.getByRole('button', { name: /Open navigation menu/i });
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');

    const mobileNav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    expect(mobileNav).toBeTruthy();
    expect(screen.getAllByText('Dashboard').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Open Profile')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: /Mobile navigation/i })).toBeNull();
  });

  it('binds dialog aria attributes, closes on Escape, and restores body overflow', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog
        open
        onClose={onClose}
        title="Delete Project"
        description="This action cannot be undone."
      >
        <button type="button">Confirm</button>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Delete Project');
    expect(document.getElementById(describedBy!)?.textContent).toBe(
      'This action cannot be undone.',
    );
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Dialog
        open={false}
        onClose={onClose}
        title="Delete Project"
        description="This action cannot be undone."
      >
        <button type="button">Confirm</button>
      </Dialog>,
    );
    expect(document.body.style.overflow).toBe('');
  });

  it('connects Input and Select feedback descriptions via aria-describedby and aria-invalid', () => {
    render(
      <div>
        <Input label="Email Address" error="Invalid email format" defaultValue="bad" />
        <Select label="Project Status" hint="Controls visibility on portfolio">
          <option value="ACTIVE">Active</option>
        </Select>
        <SuccessBanner message="Profile saved." onDismiss={vi.fn()} />
      </div>,
    );

    const emailInput = screen.getByLabelText('Email Address');
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    const errorId = emailInput.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)?.textContent).toBe('Invalid email format');

    const statusSelect = screen.getByLabelText('Project Status');
    const hintId = statusSelect.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId!)?.textContent).toBe(
      'Controls visibility on portfolio',
    );

    const statusBanner = screen.getByRole('status');
    expect(statusBanner.textContent).toContain('Profile saved.');
  });
});
