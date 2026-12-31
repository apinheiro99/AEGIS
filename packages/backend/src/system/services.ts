import { runSudoMaybe, spawnMaybeSudo } from './procUtil.js';

export type ServiceId = 'smb' | 'nfs';

export type ServiceState = 'active' | 'inactive' | 'failed' | 'mixed';

export interface ServiceDef {
  id: ServiceId;
  label: string;
  /** Units passed to `systemctl is-active` for this service's status. */
  statusUnits: string[];
  /** Units/aliases passed to `systemctl stop`. */
  stopArgs: string[];
  /** Units/aliases passed to `systemctl start`. */
  startArgs: string[];
}

export const SERVICE_DEFS: ServiceDef[] = [
  {
    id: 'smb',
    label: 'SMB Sharing',
    // winbind is deliberately not included: it's only relevant for AD-domain-joined Samba, which
    // this app never sets up (install-webui.sh only enables smbd/nmbd, see its own systemctl
    // enable --now line) - with it included here, a fully healthy standalone install permanently
    // reported 'mixed' ("Partially running") since winbind.service is never active.
    statusUnits: ['smbd.service', 'nmbd.service'],
    stopArgs: ['smbd.service', 'nmbd.service'],
    startArgs: ['smbd.service', 'nmbd.service'],
  },
  { id: 'nfs', label: 'NFS Sharing', statusUnits: ['nfs-server.service'], stopArgs: ['nfs-server'], startArgs: ['nfs-server'] },
];

/**
 * `systemctl is-active` exits non-zero for inactive/failed units - an expected, normal outcome
 * here, not a real failure - so this collects stdout itself instead of using runSudoMaybe (which
 * would discard stdout and reject on that exit code).
 */
function isActive(units: string[]): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawnMaybeSudo('systemctl', ['is-active', ...units]);
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', (err) => reject(err));
    child.on('close', () => resolve(stdout.split('\n').map((line) => line.trim()).filter(Boolean)));
  });
}

export async function getServiceState(def: ServiceDef): Promise<ServiceState> {
  const lines = await isActive(def.statusUnits);
  if (lines.length > 0 && lines.every((l) => l === 'active')) return 'active';
  if (lines.some((l) => l === 'failed')) return 'failed';
  if (lines.length > 0 && lines.every((l) => l === 'inactive')) return 'inactive';
  return 'mixed';
}

export function startService(def: ServiceDef): Promise<{ stdout: string; stderr: string }> {
  return runSudoMaybe('systemctl', ['start', ...def.startArgs]);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Reloads the generated SMB config and starts its managed service only when no smbd accepts reloads. */
export async function reloadSmbdConfig(): Promise<void> {
  try {
    await runSudoMaybe('smbcontrol', ['smbd', 'reload-config']);
    return;
  } catch (reloadError) {
    const smb = SERVICE_DEFS.find((service) => service.id === 'smb');
    if (!smb) {
      throw new Error(`Failed to reload smbd config: ${errorMessage(reloadError)}; SMB service definition is missing`);
    }

    try {
      await startService(smb);
    } catch (startError) {
      throw new Error(`Failed to reload or start smbd after updating smb.conf (reload: ${errorMessage(reloadError)}; systemd start: ${errorMessage(startError)})`);
    }

    try {
      await runSudoMaybe('smbcontrol', ['smbd', 'reload-config']);
    } catch (retryError) {
      throw new Error(`Failed to reload or start smbd after updating smb.conf (reload: ${errorMessage(reloadError)}; retry: ${errorMessage(retryError)})`);
    }
  }
}

export function stopService(def: ServiceDef): Promise<{ stdout: string; stderr: string }> {
  return runSudoMaybe('systemctl', ['stop', ...def.stopArgs]);
}

// Sequential stop-then-start, reusing the same argv shapes as startService/stopService, rather
// than trusting `systemctl restart <multiple units>` ordering semantics for multi-unit groups
// like smb.
export async function restartService(def: ServiceDef): Promise<void> {
  await stopService(def);
  await startService(def);
}
