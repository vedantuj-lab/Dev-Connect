import type { User } from 'firebase/auth';
import { create } from 'zustand';
import type { AuthenticatedUser, DeveloperProfile } from '../../../shared/src/types.ts';

interface AuthState {
  firebaseUser: User | null;
  sessionUser: AuthenticatedUser | null;
  csrfToken: string | null;
  profile: DeveloperProfile | null;
  authReady: boolean;
  setFirebaseUser: (user: User | null) => void;
  setSessionUser: (user: AuthenticatedUser | null) => void;
  setCsrfToken: (token: string | null) => void;
  setProfile: (profile: DeveloperProfile | null) => void;
  setAuthReady: (ready: boolean) => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  firebaseUser: null,
  sessionUser: null,
  csrfToken: null,
  profile: null,
  authReady: false,
  setFirebaseUser: (firebaseUser) => set({ firebaseUser }),
  setSessionUser: (sessionUser) => set({ sessionUser }),
  setCsrfToken: (csrfToken) => set({ csrfToken }),
  setProfile: (profile) => set({ profile }),
  setAuthReady: (authReady) => set({ authReady }),
  reset: () =>
    set({
      firebaseUser: null,
      sessionUser: null,
      csrfToken: null,
      profile: null,
    }),
}));
