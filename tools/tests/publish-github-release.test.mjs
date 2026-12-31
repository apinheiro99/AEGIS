import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { publishRelease, repositoryPath } from '../ci/publish-github-release.mjs';

const sha = 'a'.repeat(40);
const tag = 'v2026.12.000001';

function response(status, value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof value === 'string' ? JSON.parse(value) : value),
    text: async () => text,
  };
}

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aegis-release-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const archiveName = `aegis-${sha}.tar.gz`;
  const bytes = Buffer.from('CI-built package bytes');
  const digest = createHash('sha256').update(bytes).digest('hex');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, archiveName), bytes);
  await writeFile(path.join(directory, `${archiveName}.sha256`), `${digest}  ${archiveName}\n`);
  await writeFile(path.join(directory, `aegis-${sha}.manifest.json`), JSON.stringify({ commit_sha: sha, artifact: archiveName, sha256: digest }));
  return { directory, archiveName, bytes, digest };
}

function githubFixture({ failUploadAt = null, initialAssets = [] } = {}) {
  const requests = [];
  const oldRelease = { id: 2, tag_name: 'v2026.11.000001', assets: [] };
  let release = initialAssets.length
    ? { id: 1, tag_name: tag, draft: true, assets: structuredClone(initialAssets), upload_url: `https://uploads.github.com/repos/apinheiro99/AEGIS/releases/1/assets{?name,label}` }
    : null;
  let nextAssetId = 1;
  let uploadAttempts = 0;
  let createAttempts = 0;
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(url);
    const method = options.method ?? 'GET';
    requests.push({ url: parsed.href, method, headers: options.headers ?? {} });
    assert.equal(options.headers?.Authorization, 'Bearer test-token');
    if (parsed.hostname === 'uploads.github.com' && method === 'POST') {
      uploadAttempts += 1;
      if (uploadAttempts === failUploadAt) return response(500, 'upload failed');
      const name = parsed.searchParams.get('name');
      const bytes = Buffer.from(options.body);
      const asset = { id: nextAssetId++, name, state: 'uploaded', digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` };
      release.assets.push(asset);
      return response(201, asset);
    }
    if (parsed.pathname.endsWith(`/releases/tags/${tag}`) && method === 'GET') {
      return release && !release.draft ? response(200, structuredClone(release)) : response(404, 'missing');
    }
    if (parsed.pathname.endsWith('/releases') && method === 'POST') {
      createAttempts += 1;
      if (release) return response(422, 'release already exists');
      release = { id: 1, tag_name: tag, draft: true, assets: [], upload_url: `https://uploads.github.com/repos/apinheiro99/AEGIS/releases/1/assets{?name,label}` };
      return response(201, structuredClone(release));
    }
    if (parsed.pathname === '/repos/apinheiro99/AEGIS/releases/1' && method === 'GET') {
      return release ? response(200, structuredClone(release)) : response(404, 'missing');
    }
    if (parsed.pathname.endsWith('/releases') && method === 'GET') return response(200, [...(release ? [structuredClone(release)] : []), ...(oldRelease.deleted ? [] : [oldRelease])]);
    if (parsed.pathname === '/repos/apinheiro99/AEGIS/releases/1' && method === 'PATCH') {
      Object.assign(release, JSON.parse(options.body));
      return response(200, structuredClone(release));
    }
    if (parsed.pathname === '/repos/apinheiro99/AEGIS/releases/2' && method === 'DELETE') { oldRelease.deleted = true; return response(204, ''); }
    if (/\/releases\/assets\/\d+$/.test(parsed.pathname) && method === 'DELETE') {
      release.assets = release.assets.filter((asset) => asset.id !== Number(parsed.pathname.split('/').at(-1)));
      return response(204, '');
    }
    throw new Error(`unexpected API request ${method} ${parsed.href}`);
  };
  return { fetchImpl, requests, get release() { return release; }, get createAttempts() { return createAttempts; }, oldRelease };
}

test('parses supported GitHub repository forms', () => {
  assert.equal(repositoryPath('git@github.com:apinheiro99/AEGIS.git'), 'apinheiro99/AEGIS');
  assert.equal(repositoryPath('https://github.com/apinheiro99/AEGIS'), 'apinheiro99/AEGIS');
  assert.throws(() => repositoryPath('https://example.invalid/user/repo'), /GITHUB_REPOSITORY/);
});

test('rejects malformed tag and commit before reading package files or calling GitHub', async () => {
  const github = githubFixture();
  await assert.rejects(publishRelease({ apiRoot: 'https://api.test', token: 'test-token', repository: 'apinheiro99/AEGIS', tag: 'not-a-release', sha, directory: '/missing', fetchImpl: github.fetchImpl }), /tag or tested commit SHA is malformed/);
  assert.equal(github.requests.length, 0);
});

test('publishes and verifies exact assets before deleting old releases', async (t) => {
  const pkg = await fixture(t);
  const github = githubFixture();
  const result = await publishRelease({ apiRoot: 'https://api.test', token: 'test-token', repository: 'git@github.com:apinheiro99/AEGIS.git', tag, sha, directory: pkg.directory, fetchImpl: github.fetchImpl });

  assert.equal(result.releaseId, 1);
  assert.equal(github.release.draft, false);
  assert.equal(github.release.assets.length, 3);
  assert.equal(github.createAttempts, 1);
  assert.ok(github.requests.findIndex((request) => request.method === 'PATCH') < github.requests.findIndex((request) => request.method === 'DELETE' && request.url.endsWith('/releases/2')));
  assert.ok(github.requests.every((request) => request.headers.Authorization === 'Bearer test-token'));
});

test('resumes a draft after partial upload without creating a second release or uploading matching assets again', async (t) => {
  const pkg = await fixture(t);
  const github = githubFixture({ failUploadAt: 2 });
  const input = { apiRoot: 'https://api.test', token: 'test-token', repository: 'apinheiro99/AEGIS', tag, sha, directory: pkg.directory, fetchImpl: github.fetchImpl };

  await assert.rejects(publishRelease(input), /returned 500/);
  assert.equal(github.release.draft, true);
  assert.equal(github.release.assets.length, 1);

  const result = await publishRelease(input);

  assert.equal(result.releaseId, 1);
  assert.equal(github.createAttempts, 1, 'retry must reuse the existing draft');
  assert.equal(github.release.draft, false);
  assert.deepEqual(github.release.assets.map((asset) => asset.name).sort(), [
    `aegis-${sha}.manifest.json`,
    `aegis-${sha}.tar.gz`,
    `aegis-${sha}.tar.gz.sha256`,
  ]);
  const uploadNames = github.requests
    .filter((request) => request.method === 'POST' && new URL(request.url).hostname === 'uploads.github.com')
    .map((request) => new URL(request.url).searchParams.get('name'));
  assert.equal(uploadNames.filter((name) => name === `aegis-${sha}.tar.gz`).length, 1, 'the matching package must not upload again');
  assert.equal(uploadNames.filter((name) => name === `aegis-${sha}.tar.gz.sha256`).length, 2, 'the failed sidecar upload must be retried');
  assert.equal(uploadNames.filter((name) => name === `aegis-${sha}.manifest.json`).length, 1);
});

test('replaces a mismatched draft asset and verifies the replacement before publication', async (t) => {
  const pkg = await fixture(t);
  const wrongBytes = Buffer.from('stale package bytes');
  const github = githubFixture({ initialAssets: [{
    id: 3,
    name: `aegis-${sha}.tar.gz`,
    state: 'uploaded',
    digest: `sha256:${createHash('sha256').update(wrongBytes).digest('hex')}`,
  }] });

  await publishRelease({ apiRoot: 'https://api.test', token: 'test-token', repository: 'apinheiro99/AEGIS', tag, sha, directory: pkg.directory, fetchImpl: github.fetchImpl });

  const publishedArchive = github.release.assets.find((asset) => asset.name === `aegis-${sha}.tar.gz`);
  assert.equal(publishedArchive.digest, `sha256:${pkg.digest}`);
  assert.equal(github.requests.filter((request) => request.method === 'DELETE' && request.url.endsWith('/releases/assets/3')).length, 1);
  assert.equal(github.createAttempts, 0, 'an existing draft must be reused');
  assert.equal(github.release.draft, false);
});

test('rejects an archive whose checksum sidecar is wrong before any API write', async (t) => {
  const pkg = await fixture(t);
  await writeFile(path.join(pkg.directory, `${pkg.archiveName}.sha256`), `0  ${pkg.archiveName}\n`);
  const github = githubFixture();

  await assert.rejects(publishRelease({ apiRoot: 'https://api.test', token: 'test-token', repository: 'apinheiro99/AEGIS', tag, sha, directory: pkg.directory, fetchImpl: github.fetchImpl }), /does not match its SHA-256/);
  assert.equal(github.requests.length, 0);
});

test('does not delete old releases when asset upload fails', async (t) => {
  const pkg = await fixture(t);
  const github = githubFixture({ failUploadAt: 1 });

  await assert.rejects(publishRelease({ apiRoot: 'https://api.test', token: 'test-token', repository: 'apinheiro99/AEGIS', tag, sha, directory: pkg.directory, fetchImpl: github.fetchImpl }), /returned 500/);
  assert.equal(github.requests.some((request) => request.method === 'DELETE' && request.url.endsWith('/releases/2')), false);
});
