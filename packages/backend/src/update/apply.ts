import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NmdClient } from '../nmd/index.js';
import { spawnMaybeSudo } from '../system/procUtil.js';
import { config } from '../config.js';
import { currentKernelRelease, getUpdateRelease, isSupportedNonraidKernel, type ReleaseAsset, type UpdateComponentKey } from './service.js';

const OUTPUT_TAIL_LINES = 200;
const NONRAID_DRIVER_VERSION_FILE = '/etc/nonraid/driver-version';
const NONRAID_TOOLS_VERSION_FILE = '/etc/nonraid/tools-version';

export interface ApplyResult {
  ok: boolean;
  message: string;
  output: string;
}

let updateInProgress = false;
let aegisActivationPending = false;

function outputTail(output: string): string {
  return output.split('\n').slice(-OUTPUT_TAIL_LINES).join('\n');
}

function runProgram(command: string, args: string[]): Promise<ApplyResult> {
  return new Promise((resolve) => {
    const child = spawnMaybeSudo(command, args);
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
    child.on('error', (error) => resolve({ ok: false, message: `Could not start ${command}: ${error.message}`, output: outputTail(output) }));
    child.on('close', (code) => resolve(code === 0
      ? { ok: true, message: 'Command completed successfully.', output: outputTail(output) }
      : { ok: false, message: `${command} exited with code ${code}`, output: outputTail(output) }));
  });
}

async function downloadAsset(asset: ReleaseAsset, directory: string): Promise<{ path: string; bytes: Buffer }> {
  if (!/^https:\/\/github\.com\//.test(asset.url)) throw new Error(`refusing non-GitHub asset URL for ${asset.name}`);
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`download of ${asset.name} returned ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (digest !== asset.digest) throw new Error(`SHA-256 mismatch for ${asset.name}`);
  const file = path.join(directory, asset.name);
  await writeFile(file, bytes, { mode: 0o600, flag: 'wx' });
  return { path: file, bytes };
}

export async function applyWebuiUpdate(): Promise<ApplyResult> {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'aegis-update-'));
  try {
    const release = await getUpdateRelease('aegis');
    const archive = release.assets.find((asset) => /^aegis-[a-f0-9]{40}\.tar\.gz$/.test(asset.name));
    const checksum = release.assets.find((asset) => asset.name === `${archive?.name}.sha256`);
    const manifestAsset = release.assets.find((asset) => /^aegis-[a-f0-9]{40}\.manifest\.json$/.test(asset.name));
    if (!archive || !checksum || !manifestAsset) throw new Error('latest AEGIS Release is missing its package, checksum or manifest');
    const [packageFile, checksumFile, manifestFile] = await Promise.all([
      downloadAsset(archive, temporary), downloadAsset(checksum, temporary), downloadAsset(manifestAsset, temporary),
    ]);
    const manifest = JSON.parse(manifestFile.bytes.toString('utf8')) as { commit_sha?: string; artifact?: string; sha256?: string };
    const hash = createHash('sha256').update(packageFile.bytes).digest('hex');
    const commitSha = manifest.commit_sha;
    if (!/^[a-f0-9]{40}$/.test(commitSha ?? '') || manifest.artifact !== archive.name || manifest.sha256 !== hash) {
      throw new Error('AEGIS manifest does not match the downloaded package');
    }
    if (checksumFile.bytes.toString('utf8').trim() !== `${hash}  ${archive.name}`) throw new Error('AEGIS SHA-256 sidecar does not match the package');
    return await runProgram(config.updateInstallScriptPath, ['prepare', commitSha!, temporary, release.version]);
  } catch (error) {
    return { ok: false, message: (error as Error).message, output: '' };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Activate only after the HTTP response is sent. The detached installer survives the backend's
 * systemd restart, while KillMode=process leaves share mount helpers untouched. */
export function activatePreparedWebuiUpdate(): void {
  const child = spawn(config.updateInstallScriptPath, ['activate'], { detached: true, stdio: 'ignore' });
  child.unref();
}

export async function applyDriverUpdate(nmd: NmdClient): Promise<ApplyResult> {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'nonraid-update-'));
  try {
    const release = await getUpdateRelease('nonraid');
    if (!release.driverVersion || !release.toolsVersion) throw new Error('official NonRAID release versions are incomplete');
    const kernel = await currentKernelRelease();
    if (!(await isSupportedNonraidKernel(kernel, release.body))) throw new Error(`NonRAID does not declare support for kernel ${kernel}`);
    const [dkms, tools] = release.assets;
    if (!dkms || !tools) throw new Error('official NonRAID release packages are incomplete');
    const downloaded = await Promise.all([downloadAsset(dkms, temporary), downloadAsset(tools, temporary)]);
    let state: string;
    try {
      state = (await nmd.getStatus()).array.state;
    } catch (error) {
      throw new Error(`Could not verify array state after package download; NonRAID update refused: ${(error as Error).message}`);
    }
    if (state !== 'STOPPED') throw new Error(`Array state changed during package download (current state: ${state}); NonRAID update refused.`);
    const install = await runProgram('dpkg', ['--install', downloaded[0].path, downloaded[1].path]);
    if (!install.ok) return install;
    const status = await runProgram('dkms', ['status', '-m', 'nonraid-dkms', '-v', release.driverVersion, '-k', kernel]);
    if (!status.ok || !status.output.includes('installed')) {
      return { ok: false, message: `NonRAID DKMS did not report ${release.driverVersion} installed for ${kernel}`, output: status.output };
    }
    await writeFile(NONRAID_DRIVER_VERSION_FILE, `${release.driverVersion}\n`, { mode: 0o600 });
    await writeFile(NONRAID_TOOLS_VERSION_FILE, `${release.toolsVersion}\n`, { mode: 0o600 });
    return { ...install, message: `NonRAID ${release.driverVersion} and tools ${release.toolsVersion} installed. The running module was not reloaded.` };
  } catch (error) {
    return { ok: false, message: (error as Error).message, output: '' };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function applyComponentUpdate(component: UpdateComponentKey, nmd: NmdClient): Promise<ApplyResult> {
  if (updateInProgress || aegisActivationPending) {
    return { ok: false, message: 'Another system update is already in progress.', output: '' };
  }
  updateInProgress = true;
  try {
    const result = component === 'aegis' ? await applyWebuiUpdate() : await applyDriverUpdate(nmd);
    if (component === 'aegis' && result.ok) aegisActivationPending = true;
    return result;
  } finally {
    updateInProgress = false;
  }
}
