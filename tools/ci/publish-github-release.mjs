import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function repositoryPath(value) {
  const match = value.match(/^(?:git@github\.com:|https?:\/\/github\.com\/)?([^/:]+)\/([^/]+?)(?:\.git)?$/i);
  if (!match) throw new Error('GITHUB_REPOSITORY must identify one GitHub owner/repository');
  return `${match[1]}/${match[2]}`;
}

export async function publishRelease({ apiRoot = 'https://api.github.com', token, repository, tag, sha, directory = 'artifacts', fetchImpl = fetch }) {
  if (!token || !repository || !tag || !sha) throw new Error('GitHub release publishing requires GITHUB_RELEASE_TOKEN, GITHUB_REPOSITORY, RELEASE_TAG and CI_COMMIT_SHA');
  if (!/^v\d{4}\.\d{2}\.\d{6}$/.test(tag) || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('GitHub release tag or tested commit SHA is malformed');
  const repo = repositoryPath(repository);
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2026-03-10',
  };

  async function api(url, options = {}) {
    const response = await fetchImpl(url, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`GitHub release API ${options.method ?? 'GET'} returned ${response.status}: ${body.slice(0, 500)}`);
    }
    return response.status === 204 ? null : response.json();
  }

  const endpoint = `${apiRoot}/repos/${repo}`;
  async function findReleaseForTag() {
    try {
      return await api(`${endpoint}/releases/tags/${encodeURIComponent(tag)}`);
    } catch (error) {
      if (!String(error.message).includes('returned 404')) throw error;
    }

    // GitHub's by-tag endpoint returns published releases only. A retry after a
    // partial upload must find the existing draft through the authenticated list.
    for (let page = 1; ; page += 1) {
      const releases = await api(`${endpoint}/releases?per_page=100&page=${page}`);
      const draft = releases.find((item) => item.tag_name === tag);
      if (draft) return draft;
      if (releases.length < 100) return null;
    }
  }

  const archiveName = `aegis-${sha}.tar.gz`;
  const names = [archiveName, `${archiveName}.sha256`, `aegis-${sha}.manifest.json`];
  const assets = await Promise.all(names.map(async (name) => ({ name, bytes: await readFile(path.join(directory, name)) })));
  const expectedHash = createHash('sha256').update(assets[0].bytes).digest('hex');
  const sidecar = assets[1].bytes.toString('utf8').trim();
  const manifest = JSON.parse(assets[2].bytes.toString('utf8'));
  if (sidecar !== `${expectedHash}  ${archiveName}`) throw new Error('built archive does not match its SHA-256 sidecar');
  if (manifest.commit_sha !== sha || manifest.artifact !== archiveName || manifest.sha256 !== expectedHash) {
    throw new Error('built archive manifest does not match the tested commit and package');
  }

  let release = await findReleaseForTag();
  if (!release) {
    release = await api(`${endpoint}/releases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, name: tag, body: `AEGIS ${tag}\n\nGitLab tested commit: ${sha}`, draft: true, prerelease: false }),
    });
  }
  if (release.tag_name !== tag) throw new Error('GitHub returned a Release for a different tag');

  const uploadUrl = release.upload_url?.replace(/\{\?name,label\}$/, '');
  if (!uploadUrl || new URL(uploadUrl).hostname !== 'uploads.github.com') throw new Error('GitHub returned an invalid Release asset upload URL');
  for (const asset of assets) {
    const existing = (release.assets ?? []).find((item) => item.name === asset.name);
    const digest = `sha256:${createHash('sha256').update(asset.bytes).digest('hex')}`;
    if (existing?.digest === digest) continue;
    if (existing) await api(`${endpoint}/releases/assets/${existing.id}`, { method: 'DELETE' });
    await api(`${uploadUrl}?name=${encodeURIComponent(asset.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': asset.name.endsWith('.json') ? 'application/json' : 'application/octet-stream' },
      body: asset.bytes,
    });
  }

  release = await api(`${endpoint}/releases/${release.id}`);
  for (const asset of assets) {
    const published = (release.assets ?? []).find((item) => item.name === asset.name);
    const digest = `sha256:${createHash('sha256').update(asset.bytes).digest('hex')}`;
    if (!published || published.digest !== digest || published.state !== 'uploaded') {
      throw new Error(`GitHub Release asset verification failed for ${asset.name}`);
    }
  }
  for (const extra of release.assets ?? []) {
    if (!names.includes(extra.name)) await api(`${endpoint}/releases/assets/${extra.id}`, { method: 'DELETE' });
  }
  release = await api(`${endpoint}/releases/${release.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draft: false, prerelease: false, make_latest: 'true' }),
  });

  while (true) {
    const releases = await api(`${endpoint}/releases?per_page=100&page=1`);
    const oldReleases = releases.filter((item) => item.id !== release.id);
    if (oldReleases.length === 0) break;
    for (const old of oldReleases) await api(`${endpoint}/releases/${old.id}`, { method: 'DELETE' });
  }
  return { tag, assets: names, releaseId: release.id };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await publishRelease({
    token: process.env.GITHUB_RELEASE_TOKEN,
    repository: process.env.GITHUB_REPOSITORY,
    tag: process.env.RELEASE_TAG,
    sha: process.env.CI_COMMIT_SHA,
    directory: process.env.RELEASE_ARTIFACTS_DIR ?? 'artifacts',
  });
  console.log(`published ${result.tag} assets: ${result.assets.join(', ')}`);
}
