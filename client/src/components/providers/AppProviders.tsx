import { QueryClientProvider } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import { useEffect, type ReactNode } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { useSocketSync } from '../../hooks/useSocket.ts';
import { fetchCurrentAuthSession } from '../../lib/apiClient.ts';
import { auth } from '../../lib/firebase.ts';
import { ensureDeveloperBootstrap } from '../../lib/firestoreService.ts';
import { queryClient } from '../../lib/queryClient.ts';
import { useAuthStore } from '../../stores/useAuthStore.ts';
import { AppErrorBoundary } from '../ui/StateViews.tsx';

function AuthAndSocketSync({ children }: { children: ReactNode }) {
  const { setFirebaseUser, setSessionUser, setCsrfToken, setProfile, setAuthReady } =
    useAuthStore();
  useSocketSync();

  useEffect(() => {
    let firebaseChecked = false;
    let backendChecked = false;

    const markReadyIfDone = () => {
      if (firebaseChecked && backendChecked) {
        setAuthReady(true);
      }
    };

    void fetchCurrentAuthSession()
      .then((session) => {
        if (session) {
          setSessionUser(session.user);
          setCsrfToken(session.csrfToken);
        } else {
          setSessionUser(null);
        }
      })
      .catch(() => {
        setSessionUser(null);
      })
      .finally(() => {
        backendChecked = true;
        markReadyIfDone();
      });

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const profile = await ensureDeveloperBootstrap(user);
          setProfile(profile);
        } catch (err) {
          console.error('Failed to bootstrap developer profile:', err);
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      firebaseChecked = true;
      markReadyIfDone();
    });

    return () => unsubscribe();
  }, [setAuthReady, setCsrfToken, setFirebaseUser, setProfile, setSessionUser]);

  return <>{children}</>;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthAndSocketSync>{children}</AuthAndSocketSync>
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
