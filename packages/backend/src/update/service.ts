import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { BUILD_TAG } from '../buildInfo.generated.js';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);
const AEGIS_REPO = 'apinheiro99/AEGIS';
const NONRAID_REPO = 'qvr/nonraid';
const NONRAID_DRIVER_VERSION_FILE = '/etc/nonraid/driver-version';
const NONRAID_TOOLS_VERSION_FILE = '/etc/nonraid/tools-version';
const DRIVER_MODULE_SYSFS_PATH = '/sys/module/md_nonraid';
const GITHUB_API = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 10_000;

export interface ReleaseAsset {
  name: string;
  url: string;
  digest: string | null;
  state: string;
}

export interface UpdateRelease {
  component: UpdateComponentKey;
  version: string;
  body: string;
  assets: ReleaseAsset[];
  driverVersion?: string;
  toolsVersion?: string;
}

interface GitHubRelease {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

export interface ComponentUpdateStatus {
  installed: string | null;
  latest: string | null;
  upToDate: boolean | null;
  checkError: string | null;
  runningMatchesInstalled: boolean | null;
}

export interface UpdateStatus {
  nonraid: ComponentUpdateStatus;
  aegis: ComponentUpdateStatus;
  checkedAt: number | null;
}

export type UpdateComponentKey = 'nonraid' | 'aegis';

async function githubJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal: controller.signal });
    if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
    return await response.json();
  } catch (error) {
    throw new Error(`could not read GitHub release metadata: ${(error as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

function parseRelease(value: unknown): { tag: string; body: string; assets: ReleaseAsset[] } {
  if (!value || typeof value !== 'object') throw new Error('GitHub release metadata is malformed');
  const release = value as GitHubRelease;
  if (typeof release.tag_name !== 'string' || !release.tag_name || release.draft === true || release.prerelease === true || !Array.isArray(release.assets)) {
    throw new Error('GitHub release metadata is incomplete or unpublished');
  }
  const assets = release.assets.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new Error('GitHub release contains a malformed asset');
    const asset = entry as Record<string, unknown>;
    if (typeof asset.name !== 'string' || typeof asset.browser_download_url !== 'string' || typeof asset.state !== 'string') {
      throw new Error('GitHub release asset metadata is incomplete');
    }
    return { name: asset.name, url: asset.browser_download_url, digest: typeof asset.digest === 'string' ? asset.digest : null, state: asset.state };
  });
  return { tag: release.tag_name, body: typeof release.body === 'string' ? release.body : '', assets };
}

function selectOneAsset(assets: ReleaseAsset[], pattern: RegExp, label: string): ReleaseAsset {
  const found = assets.filter((asset) => pattern.test(asset.name) && asset.state === 'uploaded');
  if (found.length !== 1) throw new Error(`release must contain exactly one uploaded ${label} asset`);
  const asset = found[0];
  if (!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest ?? '')) throw new Error(`${label} asset has no valid GitHub SHA-256 digest`);
  return asset;
}

async function latestAegisRelease(): Promise<UpdateRelease> {
  const parsed = parseRelease(await githubJson(`${GITHUB_API}/repos/${AEGIS_REPO}/releases/latest`));
  if (!/^v\d{4}\.\d{2}\.\d{6}$/.test(parsed.tag)) throw new Error('latest AEGIS Release has an invalid release tag');
  selectOneAsset(parsed.assets, /^aegis-[a-f0-9]{40}\.tar\.gz$/, 'AEGIS package');
  selectOneAsset(parsed.assets, /^aegis-[a-f0-9]{40}\.tar\.gz\.sha256$/, 'AEGIS checksum');
  selectOneAsset(parsed.assets, /^aegis-[a-f0-9]{40}\.manifest\.json$/, 'AEGIS manifest');
  return { component: 'aegis', version: parsed.tag, body: parsed.body, assets: parsed.assets };
}

async function latestNonraidReleases(): Promise<UpdateRelease> {
  const values = await githubJson(`${GITHUB_API}/repos/${NONRAID_REPO}/releases?per_page=100`);
  if (!Array.isArray(values)) throw new Error('NonRAID release list is malformed');
  const releases = values.map(parseRelease);
  const driver = releases.find((release) => /^nonraid-dkms-\d+\.\d+\.\d+$/.test(release.tag));
  const tools = releases.find((release) => /^nonraid-tools-\d+\.\d+\.\d+$/.test(release.tag));
  if (!driver || !tools) throw new Error('official NonRAID DKMS and tools Releases are both required');
  const driverVersion = driver.tag.replace(/^nonraid-dkms-/, '');
  const toolsVersion = tools.tag.replace(/^nonraid-tools-/, '');
  return {
    component: 'nonraid',
    version: `DKMS ${driverVersion} / tools ${toolsVersion}`,
    driverVersion,
    toolsVersion,
    body: `${driver.body}\n\n${tools.body}`,
    assets: [
      selectOneAsset(driver.assets, /^nonraid-dkms_[^/]+\.deb$/, 'NonRAID DKMS package'),
      selectOneAsset(tools.assets, /^nonraid-tools_[^/]+\.deb$/, 'NonRAID tools package'),
    ],
  };
}

export async function getUpdateRelease(component: UpdateComponentKey, tag?: string): Promise<UpdateRelease> {
  if (component === 'aegis' && tag) {
    const parsed = parseRelease(await githubJson(`${GITHUB_API}/repos/${AEGIS_REPO}/releases/tags/${encodeURIComponent(tag)}`));
    if (parsed.tag !== tag) throw new Error('requested AEGIS release tag does not match GitHub response');
    return { component, version: parsed.tag, body: parsed.body, assets: parsed.assets };
  }
  return component === 'aegis' ? latestAegisRelease() : latestNonraidReleases();
}

async function readTextFile(file: string): Promise<string | null> {
  try { return (await readFile(file, 'utf8')).trim() || null; } catch { return null; }
}

async function isDriverLoadedCurrent(): Promise<boolean | null> {
  try {
    const [moduleStat, versionStat] = await Promise.all([stat(DRIVER_MODULE_SYSFS_PATH), stat(NONRAID_DRIVER_VERSION_FILE)]);
    return moduleStat.mtimeMs >= versionStat.mtimeMs;
  } catch { return null; }
}

async function installedAegisVersion(): Promise<string | null> {
  return (await readTextFile(config.aegisReleasePath)) ?? BUILD_TAG;
}

async function checkComponent(component: UpdateComponentKey, installed: string | null, runningMatchesInstalled: boolean | null = null): Promise<ComponentUpdateStatus> {
  try {
    const release = await getUpdateRelease(component);
    const upToDate = installed && release.version ? installed === release.version : null;
    return { installed, latest: release.version, upToDate, checkError: null, runningMatchesInstalled };
  } catch (error) {
    return { installed, latest: null, upToDate: null, checkError: (error as Error).message, runningMatchesInstalled };
  }
}

let cached: UpdateStatus | null = null;

export async function checkForUpdates(force: boolean): Promise<UpdateStatus> {
  if (cached && !force) return cached;
  const [driverVersion, toolsVersion, driverLoadedCurrent, aegisVersion] = await Promise.all([
    readTextFile(NONRAID_DRIVER_VERSION_FILE), readTextFile(NONRAID_TOOLS_VERSION_FILE), isDriverLoadedCurrent(), installedAegisVersion(),
  ]);
  const nonraidInstalled = driverVersion && toolsVersion ? `DKMS ${driverVersion} / tools ${toolsVersion}` : null;
  const [nonraid, aegis] = await Promise.all([
    checkComponent('nonraid', nonraidInstalled, driverLoadedCurrent),
    checkComponent('aegis', aegisVersion),
  ]);
  cached = { nonraid, aegis, checkedAt: Date.now() };
  return cached;
}

export function hasUpdateAvailable(component: ComponentUpdateStatus): boolean {
  if (component.upToDate === false) return true;
  return component.upToDate === null && component.installed === null && component.latest !== null;
}

export async function fetchReleaseNotes(repoUrl: string, tag: string): Promise<string | null> {
  const match = repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (!match) throw new Error(`Not a github.com repo URL: ${repoUrl}`);
  const [, owner, repo] = match;
  const parsed = parseRelease(await githubJson(`${GITHUB_API}/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`));
  return parsed.body.trim() || null;
}

export function repoUrlForComponent(component: UpdateComponentKey): string {
  return `https://github.com/${component === 'nonraid' ? NONRAID_REPO : AEGIS_REPO}.git`;
}

export function lastKnownUpdateStatus(): UpdateStatus {
  return cached ?? {
    nonraid: { installed: null, latest: null, upToDate: null, checkError: null, runningMatchesInstalled: null },
    aegis: { installed: null, latest: null, upToDate: null, checkError: null, runningMatchesInstalled: null },
    checkedAt: null,
  };
}

export async function isSupportedNonraidKernel(kernel: string, releaseBody: string): Promise<boolean> {
  const match = kernel.match(/^(\d+)\.(\d+)\./);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!/Compatible with kernel versions 6\.1\s*-\s*6\.8 and 6\.11 and later/i.test(releaseBody)) return false;
  return (major === 6 && (minor >= 1 && minor <= 8 || minor >= 11)) || (major > 6 && major <= 7);
}

export async function currentKernelRelease(): Promise<string> {
  const { stdout } = await execFileAsync('uname', ['-r'], { timeout: REQUEST_TIMEOUT_MS });
  return stdout.trim();
}
