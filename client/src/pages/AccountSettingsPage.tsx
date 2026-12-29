import { useMutation, useQuery } from '@tanstack/react-query';
import { ExternalLink, Github } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import {
  disconnectGitHubOAuth,
  fetchCapabilities,
  fetchCurrentAuthSession,
  fetchGitHubOAuthUrl,
  fetchGitHubProfile,
  fetchGitHubStatus,
  getApiBaseUrl,
  getApiOrigin,
  unlinkV1GitHubAccount,
} from '../lib/apiClient.ts';
import { getUserSettings, updateUserSettings } from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

export function AccountSettingsPage() {
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const sessionUser = useAuthStore((s) => s.sessionUser);
  const csrfToken = useAuthStore((s) => s.csrfToken);
  const setSessionUser = useAuthStore((s) => s.setSessionUser);
  const setCsrfToken = useAuthStore((s) => s.setCsrfToken);
  const uid = firebaseUser?.uid;

  const [emailNotifications, setEmailNotifications] = useState(true);
  const [connectionAlerts, setConnectionAlerts] = useState(true);
  const [endorsementAlerts, setEndorsementAlerts] = useState(true);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['userSettings', uid],
    queryFn: () => getUserSettings(uid!),
    enabled: Boolean(uid),
  });

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: fetchCapabilities,
  });

  const githubStatusQuery = useQuery({
    queryKey: ['githubStatus'],
    queryFn: fetchGitHubStatus,
  });

  const githubProfileQuery = useQuery({
    queryKey: ['githubProfile'],
    queryFn: fetchGitHubProfile,
    enabled: Boolean(githubStatusQuery.data?.connected),
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setEmailNotifications(settingsQuery.data.emailNotifications);
    setConnectionAlerts(settingsQuery.data.connectionAlerts);
    setEndorsementAlerts(settingsQuery.data.endorsementAlerts);
  }, [settingsQuery.data]);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const syncGitHubIntegrationState = async () => {
    void queryClient.invalidateQueries({ queryKey: ['githubStatus'] });
    void queryClient.invalidateQueries({ queryKey: ['githubProfile'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
    try {
      const refreshed = await fetchCurrentAuthSession();
      if (refreshed) {
        setSessionUser(refreshed.user);
        setCsrfToken(refreshed.csrfToken);
      }
    } catch {
      // Ignore if user only signed in with Firebase
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== getApiOrigin() && event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        setGhError(null);
        void syncGitHubIntegrationState();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        setGhError(event.data.error || 'GitHub authorization failed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, []);

  const savePrefsMutation = useMutation({
    mutationFn: async () => {
      if (!uid) throw new Error('Firestore notification settings require Google sign-in.');
      await updateUserSettings(uid, {
        emailNotifications,
        connectionAlerts,
        endorsementAlerts,
      });
    },
    onSuccess: () => {
      setSettingsSaved(true);
      void queryClient.invalidateQueries({ queryKey: ['userSettings', uid] });
    },
  });

  const handleConnectGitHub = async () => {
    setGhError(null);
    setGhConnecting(true);
    try {
      const { url } = await fetchGitHubOAuthUrl();
      const popup = window.open(url, 'github_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setGhConnecting(false);
        setGhError('Popup was blocked by the browser. Allow popups and try again.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        await syncGitHubIntegrationState();
      }, 500);
    } catch (err) {
      setGhConnecting(false);
      setGhError(err instanceof Error ? err.message : 'Unable to start GitHub OAuth');
    }
  };

  const handleDisconnectGitHub = async () => {
    setGhError(null);
    try {
      if (githubStatusQuery.data?.connected) {
        await disconnectGitHubOAuth(csrfToken);
      }
      if (sessionUser?.githubLinked) {
        const res = await unlinkV1GitHubAccount(csrfToken);
        if (res?.user) {
          setSessionUser(res.user);
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['githubStatus'] });
      void queryClient.invalidateQueries({ queryKey: ['githubProfile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Unable to disconnect GitHub.');
    }
  };

  const apiBase = getApiBaseUrl() || window.location.origin;
  const callbackUrl = `${apiBase}/api/v1/auth/github/callback`;
  const isGithubLinked = Boolean(githubStatusQuery.data?.connected || sessionUser?.githubLinked);

  return (
    <AuthGate>
      <div className="max-w-3xl space-y-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
            Privacy & Integrations
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#FFFFFF] mt-1.5">
            Account Settings
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Private security sessions and notification preferences are isolated from public developer profiles.
          </p>
        </div>

        {sessionUser && (
          <Card className="glass-interactive space-y-2">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              PostgreSQL Session Security
            </h3>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              Authenticated via HTTP-only JWT cookie as{' '}
              <span className="font-mono text-[#FFFFFF]">@{sessionUser.username}</span> (
              {sessionUser.email}). CSRF protection and server-side token revocation are active.
            </p>
          </Card>
        )}

        {uid && (
          settingsQuery.isLoading ? (
            <LoadingState label="Loading account settings..." />
          ) : settingsQuery.error ? (
            <ErrorState message={settingsQuery.error.message} />
          ) : (
            <Card className="space-y-5">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
                  Notification Preferences
                </h3>
                <p className="text-xs text-[#A1A1AA] mt-1">
                  Account email: {settingsQuery.data?.email || firebaseUser?.email}
                </p>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <label className="flex items-center justify-between gap-4 min-h-[44px] py-1.5 text-sm text-[#FFFFFF]/90 cursor-pointer">
                  <span>Email digest notifications</span>
                  <input
                    type="checkbox"
                    checked={emailNotifications}
                    onChange={(e) => {
                      setEmailNotifications(e.target.checked);
                      setSettingsSaved(false);
                    }}
                    className="h-4 w-4 rounded border-white/20 bg-[#0B1020] accent-[#4F8CFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 min-h-[44px] py-1.5 text-sm text-[#FFFFFF]/90 cursor-pointer">
                  <span>Connection request alerts</span>
                  <input
                    type="checkbox"
                    checked={connectionAlerts}
                    onChange={(e) => {
                      setConnectionAlerts(e.target.checked);
                      setSettingsSaved(false);
                    }}
                    className="h-4 w-4 rounded border-white/20 bg-[#0B1020] accent-[#4F8CFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 min-h-[44px] py-1.5 text-sm text-[#FFFFFF]/90 cursor-pointer">
                  <span>Skill endorsement alerts</span>
                  <input
                    type="checkbox"
                    checked={endorsementAlerts}
                    onChange={(e) => {
                      setEndorsementAlerts(e.target.checked);
                      setSettingsSaved(false);
                    }}
                    className="h-4 w-4 rounded border-white/20 bg-[#0B1020] accent-[#4F8CFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000]"
                  />
                </label>
              </div>

              {settingsSaved && (
                <SuccessBanner
                  message="Notification preferences saved."
                  onDismiss={() => setSettingsSaved(false)}
                />
              )}

              {savePrefsMutation.error && (
                <ErrorState
                  message={
                    savePrefsMutation.error instanceof Error
                      ? savePrefsMutation.error.message
                      : 'Unable to save preferences.'
                  }
                />
              )}

              <div className="flex items-center justify-end pt-3 border-t border-white/10">
                <Button
                  variant="light"
                  size="sm"
                  loading={savePrefsMutation.isPending}
                  onClick={() => savePrefsMutation.mutate()}
                >
                  Save Preferences
                </Button>
              </div>
            </Card>
          )
        )}

        {/* GitHub OAuth Integration */}
        <Card className="glass-interactive space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h3 className="font-display text-lg font-semibold text-[#FFFFFF] flex items-center gap-2">
                <Github className="h-5 w-5 shrink-0 text-[#4F8CFF]" aria-hidden="true" />
                GitHub OAuth 2.0 Integration
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Link your GitHub account via PKCE popup OAuth to verify identity and repository ownership.
              </p>
            </div>

            {isGithubLinked ? (
              <Button variant="secondary" size="sm" onClick={handleDisconnectGitHub}>
                <span>Disconnect</span>
              </Button>
            ) : (
              <Button
                variant="light"
                size="sm"
                loading={ghConnecting}
                onClick={handleConnectGitHub}
              >
                Connect GitHub
              </Button>
            )}
          </div>

          {ghError && <ErrorState title="GitHub OAuth Notice" message={ghError} />}

          {githubProfileQuery.data ? (
            <div className="p-4 rounded-xl bg-[#0B1020]/90 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#FFFFFF] break-words">
                  {githubProfileQuery.data.name || githubProfileQuery.data.login}
                </p>
                <p className="text-xs text-[#A1A1AA] font-mono">
                  @{githubProfileQuery.data.login} · {githubProfileQuery.data.public_repos} public repos
                </p>
              </div>
              <a
                href={githubProfileQuery.data.html_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] rounded px-1 py-0.5 self-start sm:self-center shrink-0 transition-colors"
              >
                GitHub Profile <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          ) : (
            sessionUser?.githubLinked && (
              <div className="p-4 rounded-xl bg-[#0B1020]/90 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#FFFFFF] break-words">
                    GitHub Account Linked
                  </p>
                  <p className="text-xs text-[#A1A1AA] font-mono">
                    {sessionUser.githubHandle
                      ? `@${sessionUser.githubHandle} connected to your DevConnect Pro session`
                      : 'Verified GitHub OAuth connection active'}
                  </p>
                </div>
                {sessionUser.githubHandle && (
                  <a
                    href={`https://github.com/${sessionUser.githubHandle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[#4F8CFF] hover:text-[#FFFFFF] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] rounded px-1 py-0.5 self-start sm:self-center shrink-0 transition-colors"
                  >
                    GitHub Profile <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )
          )}

          <div className="pt-3 border-t border-white/10 text-xs text-[#A1A1AA] space-y-1.5">
            <p>OAuth Callback URL for GitHub App configuration:</p>
            <code className="block font-mono text-[#FFFFFF]/90 bg-[#0B1020]/90 px-3 py-2 rounded-lg border border-white/10 break-all">
              {callbackUrl}
            </code>
          </div>
        </Card>

        {/* Backend Integration Capabilities */}
        {capabilitiesQuery.data && (
          <Card className="space-y-4">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              Backend Integration Status
            </h3>
            <div className="divide-y divide-white/10 text-xs">
              {[
                { label: 'GitHub OAuth', cap: capabilitiesQuery.data.githubOAuth },
                { label: 'Cloudinary Uploads', cap: capabilitiesQuery.data.cloudinary },
                { label: 'PostgreSQL + Prisma', cap: capabilitiesQuery.data.postgresPrisma },
                { label: 'JWT Email/Password Auth', cap: capabilitiesQuery.data.jwtEmailAuth },
              ]
                .filter((item): item is { label: string; cap: NonNullable<typeof item.cap> } =>
                  Boolean(item.cap),
                )
                .map(({ label, cap }) => (
                  <div key={label} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#FFFFFF]">{label}</span>
                      <span className={cap.configured ? 'text-emerald-400 font-mono' : 'text-amber-300 font-mono'}>
                        {cap.configured ? 'Configured' : 'Unconfigured'}
                      </span>
                    </div>
                    <p className="text-[#A1A1AA]">{cap.notes}</p>
                    {Array.isArray(cap.missingEnvVars) && cap.missingEnvVars.length > 0 && (
                      <p className="font-mono text-[#A1A1AA]">
                        Required env: {cap.missingEnvVars.join(', ')}
                      </p>
                    )}
                  </div>
                ))}
            </div>
          </Card>
        )}
      </div>
    </AuthGate>
  );
}
