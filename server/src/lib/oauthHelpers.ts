import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  linkUserId?: string;
  expiresAt: number;
}

interface SessionEntry {
  accessToken: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getAllowedFrontendOrigins(): string[] {
  const candidates = [
    process.env['APP_URL'],
    process.env['FRONTEND_URL'],
    ...(process.env['CORS_ORIGINS'] ? process.env['CORS_ORIGINS'].split(',') : []),
  ];
  const origins = new Set<string>();
  for (const item of candidates) {
    const trimmed = item?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed env entries
    }
  }
  if (origins.size === 0) {
    origins.add('http://localhost:3000');
  }
  return Array.from(origins);
}

export function getPrimaryFrontendOrigin(): string {
  const raw =
    process.env['FRONTEND_URL']?.trim() ||
    process.env['CORS_ORIGINS']?.split(',')[0]?.trim() ||
    getAppUrl();
  try {
    return new URL(raw).origin;
  } catch {
    return getExpectedOrigin();
  }
}

export function getCookieBaseOptions() {
  const appUrl = getAppUrl();
  const frontendUrl = process.env['FRONTEND_URL']?.trim() || '';
  const hasHttps = appUrl.startsWith('https://') || frontendUrl.startsWith('https://');
  const isLocalHttp = !hasHttps && appUrl.startsWith('http://');
  return {
    secure: !isLocalHttp,
    sameSite: isLocalHttp ? ('lax' as const) : ('none' as const),
    path: '/',
  };
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader?: string | undefined,
): boolean {
  if (!originHeader) return false;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (getAllowedFrontendOrigins().includes(parsed.origin)) {
    return true;
  }
  return Boolean(hostHeader && parsed.host === hostHeader);
}

export function isAllowedSocketOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) {
    // Allow non-browser WebSocket clients (no Origin header); handshake auth still requires JWT
    return true;
  }
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (getAllowedFrontendOrigins().includes(parsed.origin)) {
    return true;
  }
  const hasExplicitOriginEnv = Boolean(
    process.env['APP_URL']?.trim() ||
      process.env['FRONTEND_URL']?.trim() ||
      process.env['CORS_ORIGINS']?.trim(),
  );
  if (!hasExplicitOriginEnv) {
    return (
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      parsed.protocol === 'http:'
    );
  }
  return false;
}

export function getRedirectUri(callbackPath = '/api/v1/auth/github/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createOAuthState(linkUserId?: string): {
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = toBase64Url(crypto.randomBytes(48));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    linkUserId,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeVerifier, codeChallenge };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: true; codeVerifier: string; linkUserId?: string } | { valid: false } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { valid: false };
  }

  return { valid: true, codeVerifier: entry.codeVerifier, linkUserId: entry.linkUserId };
}

export function saveSessionToken(sessionId: string, accessToken: string): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, { accessToken, expiresAt: now + SESSION_TTL_MS });
}

export function getSessionToken(sessionId: string | undefined): string | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry.accessToken;
}

export function deleteSessionToken(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const frontendOriginJson = JSON.stringify(getPrimaryFrontendOrigin()).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Authentication successful. This window will close automatically.'
    : 'Authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>DevConnect Pro OAuth Callback</title></head>
  <body style="background:#070B14;color:#F1F5F9;font-family:sans-serif;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        var targetOrigin = ${frontendOriginJson} || window.location.origin;
        if (window.opener) {
          window.opener.postMessage(msg, targetOrigin);
          window.close();
        } else {
          window.location.href = targetOrigin + (msg.type === 'OAUTH_AUTH_SUCCESS' ? '/dashboard' : '/login');
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
