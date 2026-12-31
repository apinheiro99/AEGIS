import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/service.js';
import { hashPassword } from '../src/auth/crypto.js';
import { AuthStore } from '../src/auth/store.js';
import { COOKIE_NAME } from '../src/auth/cookies.js';
import { HttpError } from '../src/httpError.js';

const origin = { secure: false };
const password = 'correct horse battery staple';

describe('AuthService preserved authentication contracts', () => {
  let dir: string;
  let file: string;
  let service: AuthService;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'auth-service-'));
    file = path.join(dir, 'auth.json');
    service = new AuthService(new AuthStore(file));
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  const cookieHeader = (cookie: string) => cookie.split(';', 1)[0];

  it('logs in from a legacy record without rewriting it and hides credential mismatch details', async () => {
    const legacy = {
      username: 'admin',
      passwordHash: await hashPassword(password),
      sessionSecret: 'session-secret',
      totp: { secret: 'legacy-secret', backupCodes: ['legacy-code'] },
      pendingTotp: { secret: 'pending-secret' },
      passkeys: [{ id: 'legacy-key', publicKey: 'legacy-public-key' }],
    };
    await writeFile(file, JSON.stringify(legacy));

    const loggedIn = await service.login('admin', password, origin);

    expect(loggedIn.body).toStrictEqual({ configured: true, authenticated: true });
    expect(await service.status(cookieHeader(loggedIn.cookie))).toStrictEqual({ configured: true, authenticated: true });
    expect(JSON.parse(await readFile(file, 'utf8'))).toStrictEqual(legacy);

    const wrongUsername = await service.login('other', password, origin).catch((error: unknown) => error);
    const wrongPassword = await service.login('admin', 'wrong password', origin).catch((error: unknown) => error);
    expect(wrongUsername).toBeInstanceOf(HttpError);
    expect(wrongPassword).toBeInstanceOf(HttpError);
    expect((wrongUsername as HttpError).status).toBe(401);
    expect((wrongPassword as HttpError).status).toBe(401);
    expect((wrongUsername as Error).message).toBe((wrongPassword as Error).message);
  });

  it('invalidates the old session after a password change and accepts the new password', async () => {
    const initial = await service.setup('admin', password, origin);
    const oldCookie = cookieHeader(initial.cookie);

    const changed = await service.changePassword(oldCookie, password, 'new password value', origin);

    expect(changed.body).toStrictEqual({ configured: true, authenticated: false });
    expect(await service.status(oldCookie)).toStrictEqual({ configured: true, authenticated: false });
    const newLogin = await service.login('admin', 'new password value', origin);
    expect(newLogin.body).toStrictEqual({ configured: true, authenticated: true });
  });

  it('keeps API tokens session-gated, returns raw secrets once, enforces scope and revocation', async () => {
    const session = await service.setup('admin', password, origin);
    const sessionCookie = cookieHeader(session.cookie);
    const created = await service.createApiToken(sessionCookie, 'automation', 'read-only');

    expect(created.token).toMatch(/^nrd_/);
    const listed = await service.listApiTokens(sessionCookie);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: created.id, name: 'automation', scope: 'read-only' });
    expect(listed[0]).not.toHaveProperty('hash');
    expect(JSON.stringify(await readFile(file, 'utf8'))).not.toContain(created.token);

    expect(await service.isAuthenticated(undefined, `Bearer ${created.token}`)).toStrictEqual({ authenticated: true, tokenScope: 'read-only' });
    await service.revokeApiToken(sessionCookie, created.id);
    expect(await service.isAuthenticated(undefined, `Bearer ${created.token}`)).toStrictEqual({ authenticated: false, tokenScope: null });
    await expect(service.createApiToken(undefined, 'not-session-gated', 'full')).rejects.toMatchObject({ status: 401 });
  });
});
