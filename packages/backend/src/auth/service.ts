import { config } from '../config.js';
import { HttpError } from '../httpError.js';
import type { AuthStore } from './store.js';
import {
  serializeClearCookie,
  serializeSessionCookie,
  parseCookies,
  COOKIE_NAME,
} from './cookies.js';
import { hashPassword, verifyPassword, signSession, verifySession, hashSecret, verifySecret, generateApiToken } from './crypto.js';
import type { RequestOrigin } from './requestOrigin.js';
import type { ApiToken, ApiTokenScope, AuthRecord, AuthStatus } from './types.js';

export interface AuthResult {
  cookie: string;
  body: AuthStatus;
}

export class AuthService {
  constructor(private store: AuthStore) {}

  async isConfigured(): Promise<boolean> {
    return (await this.store.get()) !== null;
  }

  // `authorizationHeader` is optional and only consulted when the cookie check fails - a session
  // cookie is the cheap, common case (one HMAC verify), while a bearer token means a linear scrypt
  // scan over every stored token (see verifyBearerToken below), so there's no reason to pay that
  // cost on every browser request that already carries a valid cookie.
  //
  // `tokenScope` is null for a session cookie (a real login always has full access, same as
  // before this concept existed) and for a failed/absent auth attempt - only a matched bearer
  // token carries a real scope, which requireAuth (middleware.ts) uses to 403 a mutating request
  // made with a read-only token.
  async isAuthenticated(cookieHeader: string | undefined, authorizationHeader?: string): Promise<{ authenticated: boolean; tokenScope: ApiTokenScope | null }> {
    const record = await this.store.get();
    if (!record) return { authenticated: false, tokenScope: null };
    const cookies = parseCookies(cookieHeader);
    if (verifySession(record.sessionSecret, cookies[COOKIE_NAME]) !== null) return { authenticated: true, tokenScope: null };
    const tokenScope = await this.verifyBearerToken(record, authorizationHeader);
    return { authenticated: tokenScope !== null, tokenScope };
  }

  async status(cookieHeader: string | undefined): Promise<AuthStatus> {
    const record = await this.store.get();
    if (!record) return { configured: false, authenticated: false };
    const cookies = parseCookies(cookieHeader);
    const authenticated = verifySession(record.sessionSecret, cookies[COOKIE_NAME]) !== null;
    return { configured: true, authenticated };
  }

  async setup(username: string, password: string, origin: RequestOrigin): Promise<AuthResult> {
    const passwordHash = await hashPassword(password);
    const record = await this.store.create(username, passwordHash);
    return this.issueSession(record.sessionSecret, origin);
  }

  async login(username: string, password: string, origin: RequestOrigin): Promise<AuthResult> {
    const record = await this.store.get();
    if (!record) {
      throw new HttpError(409, 'No admin account is configured yet.');
    }
    // Constant-shape check regardless of which field is wrong - a bad guess
    // fails as a generic 401, never distinguishing "no such user" from
    // "wrong password" (this is a single-account system, so username
    // mismatches are effectively part of the same guess).
    const ok = username === record.username && (await verifyPassword(password, record.passwordHash));
    if (!ok) {
      throw new HttpError(401, 'Invalid username or password.');
    }
    return this.issueSession(record.sessionSecret, origin);
  }

  logout(origin: RequestOrigin): { cookie: string } {
    return { cookie: serializeClearCookie(origin) };
  }

  // Re-checks the current password: changing it locks out every other session.
  async changePassword(cookieHeader: string | undefined, currentPassword: string, newPassword: string, origin: RequestOrigin): Promise<AuthResult> {
    await this.verifyStepUp(cookieHeader, currentPassword);
    const newHash = await hashPassword(newPassword);
    await this.store.updatePassword(newHash);
    // updatePassword regenerates the session secret, which already invalidates every existing
    // session cookie including this very request's - clear it and report logged-out rather than
    // issuing a fresh one for this session, so a password change always means "log out
    // everywhere, no exceptions" and the admin has to log back in with the new password to prove
    // it actually works.
    return { cookie: serializeClearCookie(origin), body: { configured: true, authenticated: false } };
  }

  /**
   * Password re-verification for an already-logged-in session, for an action sensitive enough to
   * want more than "has a valid session cookie". See requireStepUp in middleware.ts.
   */
  async verifyStepUp(cookieHeader: string | undefined, currentPassword: string): Promise<void> {
    const record = await this.requireSession(cookieHeader);
    if (!(await verifyPassword(currentPassword, record.passwordHash))) {
      throw new HttpError(401, 'Current password is incorrect.');
    }
  }

  // --- API tokens (CLI/scripting auth) ---

  // Session-gated like everything else above, deliberately: a token can only be minted or revoked
  // by someone who already holds a real session cookie, never by presenting another token - see
  // ApiToken's doc comment in types.ts for why that matters. Returns the raw token exactly once;
  // only its hash is ever persisted.
  async createApiToken(cookieHeader: string | undefined, name: string, scope: ApiTokenScope): Promise<{ id: string; name: string; scope: ApiTokenScope; createdAt: number; token: string }> {
    await this.requireSession(cookieHeader);
    const token = generateApiToken();
    const hash = await hashSecret(token);
    const created = await this.store.createApiToken(name, hash, scope);
    return { id: created.id, name: created.name, scope: created.scope, createdAt: created.createdAt, token };
  }

  async listApiTokens(cookieHeader: string | undefined): Promise<Omit<ApiToken, 'hash'>[]> {
    const record = await this.requireSession(cookieHeader);
    return (record.apiTokens ?? []).map(({ hash: _hash, ...rest }) => rest);
  }

  async revokeApiToken(cookieHeader: string | undefined, id: string): Promise<void> {
    await this.requireSession(cookieHeader);
    await this.store.revokeApiToken(id);
  }

  // Linear scan over every stored token, verifying each with scrypt (hashSecret's format has a
  // per-token salt, so there's no way to index straight to the right entry without recomputing the
  // hash you're trying to look up) - fine for a single-admin account with a handful of tokens, not
  // something this codebase needs to scale past. Bumps lastUsedAt best-effort on a match; never
  // awaited by the caller, matching this codebase's other fire-and-forget writes (e.g. activity
  // logging).
  private async verifyBearerToken(record: AuthRecord, authorizationHeader: string | undefined): Promise<ApiTokenScope | null> {
    if (!authorizationHeader?.startsWith('Bearer ')) return null;
    const presented = authorizationHeader.slice('Bearer '.length).trim();
    if (!presented) return null;
    for (const entry of record.apiTokens ?? []) {
      if (await verifySecret(presented, entry.hash)) {
        this.store.touchApiToken(entry.id).catch(() => {});
        return entry.scope;
      }
    }
    return null;
  }

  private async requireSession(cookieHeader: string | undefined): Promise<AuthRecord> {
    const record = await this.store.get();
    if (!record) throw new HttpError(409, 'No admin account is configured yet.');
    const cookies = parseCookies(cookieHeader);
    if (verifySession(record.sessionSecret, cookies[COOKIE_NAME]) === null) {
      throw new HttpError(401, 'Unauthorized');
    }
    return record;
  }

  private issueSession(secret: string, origin: RequestOrigin): AuthResult {
    const token = signSession(secret, config.sessionTtlMs);
    const cookie = serializeSessionCookie(token, Math.floor(config.sessionTtlMs / 1000), origin);
    return { cookie, body: { configured: true, authenticated: true } };
  }
}
