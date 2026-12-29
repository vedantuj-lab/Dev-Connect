import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { loginInputSchema } from '../../../shared/src/validation.ts';
import { GitHubOAuthButton } from '../components/auth/GitHubOAuthButton.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Input } from '../components/ui/Input.tsx';
import { ErrorState } from '../components/ui/StateViews.tsx';
import { ApiClientError, loginV1Account } from '../lib/apiClient.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

export function LoginPage() {
  const navigate = useNavigate();
  const { setSessionUser, setCsrfToken } = useAuthStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setServerError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      navigate('/dashboard');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setFieldErrors({});

    const parsed = loginInputSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      const flat = parsed.error.flatten().fieldErrors;
      for (const [key, messages] of Object.entries(flat)) {
        if (messages && messages[0]) nextErrors[key] = messages[0];
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginV1Account(parsed.data);
      setSessionUser(session.user);
      setCsrfToken(session.csrfToken);
      navigate('/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError && err.details) {
        const nextErrors: Record<string, string> = {};
        for (const [key, messages] of Object.entries(err.details)) {
          if (messages[0]) nextErrors[key] = messages[0];
        }
        setFieldErrors(nextErrors);
      }
      setServerError(err instanceof Error ? err.message : 'Login request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-[calc(100vh-10rem)] flex items-center justify-center px-4 sm:px-6 py-10 sm:py-16">
      {/* Subtle non-distracting ambient blue/violet backdrop glow (no video) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_15%,rgba(79,140,255,0.14),transparent_65%),radial-gradient(ellipse_45%_40%_at_70%_70%,rgba(139,92,246,0.10),transparent_65%)]"
      />

      <div className="relative w-full max-w-md space-y-7">
        <div className="space-y-2 text-center sm:text-left">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#4F8CFF]">
            Developer Access
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#FFFFFF]">
            Sign in to DevConnect Pro
          </h1>
          <p className="text-sm text-[#A1A1AA]">
            Access your developer profile, portfolio projects, drafts, and network notifications.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6">
          {serverError && <ErrorState title="Authentication Notice" message={serverError} />}

          <form onSubmit={handleEmailLogin} className="space-y-4" noValidate>
            <Input
              label="Email Address"
              type="email"
              autoComplete="email"
              placeholder="developer@domain.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldErrors['email']}
              required
            />
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors['password']}
              required
            />
            <Button type="submit" variant="light" size="lg" className="w-full" loading={submitting}>
              Sign In
            </Button>
          </form>

          <div className="flex items-center gap-3 py-1">
            <div aria-hidden="true" className="flex-1 h-px bg-white/10" />
            <span className="text-xs text-[#A1A1AA] whitespace-nowrap">
              Or continue with OAuth
            </span>
            <div aria-hidden="true" className="flex-1 h-px bg-white/10" />
          </div>

          <div className="space-y-3">
            <GitHubOAuthButton
              label="Sign in with GitHub"
              className="w-full"
              onAuthenticated={() => navigate('/dashboard')}
              onError={(msg) => setServerError(msg)}
            />
            <Button
              variant="secondary"
              size="lg"
              className="w-full"
              loading={googleLoading}
              onClick={handleGoogleLogin}
            >
              Sign in with Google
            </Button>
          </div>

          <p className="text-xs text-center text-[#A1A1AA] pt-1">
            New to DevConnect Pro?{' '}
            <Link
              to="/register"
              className="text-[#4F8CFF] hover:text-[#8B5CF6] font-medium py-1 inline-block transition-colors"
            >
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
