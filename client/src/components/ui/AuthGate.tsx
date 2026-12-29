import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/useAuthStore.ts';
import { Button } from './Button.tsx';
import { LoadingState } from './StateViews.tsx';

export function AuthGate({
  title = 'Sign in to access your developer workspace',
  description = 'Authenticate with your email credentials, GitHub OAuth, or Google Sign-In to manage your developer profile, projects, and network.',
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  const { firebaseUser, sessionUser, authReady } = useAuthStore();

  if (!authReady) {
    return <LoadingState label="Restoring authentication session..." />;
  }

  if (!firebaseUser && !sessionUser) {
    return (
      <div className="glass-panel rounded-2xl max-w-xl mx-auto my-8 p-6 sm:p-8 space-y-4">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
          Protected Workspace
        </p>
        <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#FFFFFF]">{title}</h2>
        <p className="text-sm text-[#A1A1AA] leading-relaxed">{description}</p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link to="/login">
            <Button variant="light">Sign In</Button>
          </Link>
          <Link to="/register">
            <Button variant="secondary">Create Account</Button>
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
