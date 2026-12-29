import { Github } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button.tsx';
import { fetchCurrentAuthSession, fetchV1GitHubOAuthUrl, getApiOrigin } from '../../lib/apiClient.ts';
import { useAuthStore } from '../../stores/useAuthStore.ts';

export function GitHubOAuthButton({
  label = 'Continue with GitHub',
  variant = 'secondary',
  size = 'lg',
  className = '',
  onAuthenticated,
  onError,
}: {
  label?: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onAuthenticated?: () => void;
  onError?: (message: string) => void;
}) {
  const { setSessionUser, setCsrfToken } = useAuthStore();
  const [connecting, setConnecting] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const syncSession = async () => {
      try {
        const session = await fetchCurrentAuthSession();
        if (session) {
          setSessionUser(session.user);
          setCsrfToken(session.csrfToken);
          onAuthenticated?.();
        }
      } catch {
        // Ignore transient checks
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== getApiOrigin() && event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        void syncSession();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        onError?.(event.data.error || 'GitHub OAuth failed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onAuthenticated, onError, setCsrfToken, setSessionUser]);

  const handleClick = async () => {
    setConnecting(true);
    try {
      const { url } = await fetchV1GitHubOAuthUrl();
      const popup = window.open(url, 'devconnect_github_oauth', 'width=600,height=720');
      if (!popup) {
        setConnecting(false);
        onError?.('Popup was blocked by the browser. Please allow popups and try again.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          const session = await fetchCurrentAuthSession();
          if (session) {
            setSessionUser(session.user);
            setCsrfToken(session.csrfToken);
            onAuthenticated?.();
          }
        } catch {
          // Ignore close check errors
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      onError?.(err instanceof Error ? err.message : 'Unable to initiate GitHub OAuth.');
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      loading={connecting}
      onClick={handleClick}
      className={className}
    >
      <Github className="h-4 w-4" />
      {connecting ? 'Connecting GitHub...' : label}
    </Button>
  );
}
