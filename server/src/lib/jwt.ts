import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/env.ts';

export const SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface AccessTokenPayload {
  sub: string;
  email: string;
  tokenVersion: number;
}

export interface VerifiedAccessToken extends AccessTokenPayload {
  iat: number;
  exp: number;
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function signAccessToken(payload: AccessTokenPayload): { token: string; expiresAt: Date } {
  const expiresAt = new Date(Date.now() + SESSION_DURATION_SECONDS * 1000);
  const token = jwt.sign(payload, getJwtSecret(), {
    expiresIn: SESSION_DURATION_SECONDS,
    issuer: 'devconnect-pro',
    audience: 'devconnect-pro-web',
  });
  return { token, expiresAt };
}

export function verifyAccessToken(token: string): VerifiedAccessToken {
  return jwt.verify(token, getJwtSecret(), {
    issuer: 'devconnect-pro',
    audience: 'devconnect-pro-web',
  }) as VerifiedAccessToken;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function timingSafeTokenEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}
