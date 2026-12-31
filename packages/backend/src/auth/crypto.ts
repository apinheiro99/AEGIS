import { randomBytes, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { signPayload, verifyPayload } from '@aegis/shared/signed-payload';
import type { SessionPayload } from './types.js';

const scryptAsync = promisify(scrypt);
const KEY_LEN = 64;

// Async scrypt (not scryptSync) deliberately - the sync version blocks the
// event loop for ~50-100ms per call, which would stall this process's other
// live pollers (SystemStatsService, the metrics sampler, ...) on every login
// attempt. The async form runs on libuv's threadpool instead.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function generateSecret(): string {
  return randomBytes(32).toString('hex');
}

// Same scrypt format as passwordHash - aliases for call sites hashing an API token.
export const hashSecret = hashPassword;
export const verifySecret = verifyPassword;

// CLI/API bearer tokens - "nrd_" prefix keeps them greppable/recognizable (e.g. in shell history
// or a leaked log line) the way "ghp_"/"sk_" prefixes work for other token systems. 24 random
// bytes base64url-encoded gives 32 chars of entropy after the prefix, comfortably more than guessing
// could cover. Hashed at rest with hashSecret, same
// as everything else in this file that isn't itself a signed cookie payload - see ApiToken's doc
// comment in types.ts.
export function generateApiToken(): string {
  return `nrd_${randomBytes(24).toString('base64url')}`;
}

// signPayload/verifyPayload live in @aegis/shared/signed-payload; session cookies use this
// purpose-tagged boundary with the admin session secret.

export function signSession(secret: string, ttlMs: number): string {
  const now = Date.now();
  return signPayload<SessionPayload>(secret, { purpose: 'session', issuedAt: now, expiresAt: now + ttlMs });
}

export function verifySession(secret: string, token: string | undefined): SessionPayload | null {
  return verifyPayload<SessionPayload>(secret, token, 'session');
}
