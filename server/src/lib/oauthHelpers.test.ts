import crypto from 'node:crypto';
import { describe, expect, it } from '@jest/globals';
import { hashPassword, signAccessToken, verifyAccessToken, verifyPassword } from './jwt.ts';
import { consumeOAuthState, createOAuthState } from './oauthHelpers.ts';

describe('Server OAuth PKCE, Argon2id, and JWT security helpers', () => {
  it('enforces single-use browser-bound OAuth CSRF state and S256 PKCE verifier/challenge', () => {
    const { state, nonce, codeVerifier, codeChallenge } = createOAuthState('user-42');

    const expectedChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(codeChallenge).toBe(expectedChallenge);

    expect(consumeOAuthState(state, 'wrong-nonce').valid).toBe(false);
    // Already consumed or mismatched must not replay
    expect(consumeOAuthState(state, nonce).valid).toBe(false);

    const fresh = createOAuthState('user-42');
    const consumed = consumeOAuthState(fresh.state, fresh.nonce);
    expect(consumed.valid).toBe(true);
    if (consumed.valid) {
      expect(consumed.codeVerifier).toBe(fresh.codeVerifier);
      expect(consumed.linkUserId).toBe('user-42');
    }

    expect(consumeOAuthState(fresh.state, fresh.nonce).valid).toBe(false);
  });

  it('hashes passwords with Argon2id and signs/verifies JWT access tokens', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);

    const { token, expiresAt } = signAccessToken({
      sub: 'u1',
      email: 'dev@example.com',
      tokenVersion: 1,
    });
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());

    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('u1');
    expect(decoded.email).toBe('dev@example.com');
    expect(decoded.tokenVersion).toBe(1);
  });
});
