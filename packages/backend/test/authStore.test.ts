import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthStore } from '../src/auth/store.js';

const token = { id: 't1', name: 'script', hash: 'aa:bb', scope: 'read-only', createdAt: 1, lastUsedAt: null };
const supported = { username: 'admin', passwordHash: 'cc:dd', sessionSecret: 'ee', apiTokens: [token] };
const legacy = {
  ...supported,
  totp: { secret: 'S', backupCodes: ['x'] },
  pendingTotp: { secret: 'P' },
  passkeys: [{ id: 'k', publicKey: 'K' }],
};

describe('AuthStore legacy 2FA fields', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'auth-'));
    file = path.join(dir, 'auth.json');
    await writeFile(file, JSON.stringify(legacy));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const saved = async () => JSON.parse(await readFile(file, 'utf8'));

  it('does not expose them and does not rewrite the file on read', async () => {
    expect(await new AuthStore(file).get()).toStrictEqual(supported);
    expect(await saved()).toEqual(legacy);
  });

  it('drops them on a token write, keeping credentials and tokens', async () => {
    await new AuthStore(file).touchApiToken('t1');
    const record = await saved();
    expect(record).toStrictEqual({ ...supported, apiTokens: [{ ...token, lastUsedAt: expect.any(Number) }] });
  });

  it('drops them on a password change', async () => {
    await new AuthStore(file).updatePassword('ff:00');
    const record = await saved();
    expect(Object.keys(record).sort()).toEqual(['apiTokens', 'passwordHash', 'sessionSecret', 'username']);
    expect(record.apiTokens).toEqual([token]);
  });
});
