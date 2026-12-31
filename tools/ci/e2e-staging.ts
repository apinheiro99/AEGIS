import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  createUserAndSetShareAccessInUi,
  setShareAccessInUi,
  verifyBackupRetentionAutosaveInUi,
  verifyOperationalRetentionAutosaveInUi,
  verifyBootBenchmarkRemovedAndDataBenchmarkPreservedInUi,
  verifyHostAdministrationRemovedAndServicesInUi,
  verifyManualUpdateCheckInUi,
  verifyShareVisibleInUi,
} from "./e2e-staging-ui.mjs";
import { waitForPrivateSmbGuestDenial } from "./e2e-staging-smb-readiness.mjs";

type EvidenceStep = {
  step: string;
  at: string;
  [key: string]: unknown;
};

type E2EEvidence = {
  base: string | undefined;
  dataDevice: string;
  steps: EvidenceStep[];
  ok: boolean;
  error?: string;
};

type ApiOptions = {
  method?: "DELETE" | "GET" | "POST" | "PUT";
  body?: unknown;
};

type ApiResult<T> = {
  response: Response;
  body: T;
};

type Disk = {
  device: string;
  model: string;
  sizeKb: number;
};

type Status = {
  array?: { state?: string };
  resync?: { active?: boolean };
  disks?: Array<{
    slot: number;
    filesystem?: { mountpoint?: string };
  }>;
};

const base = process.env.AEGIS_E2E_BASE_URL;
if (!base) throw new Error("AEGIS_E2E_BASE_URL is required");
const execFileAsync = promisify(execFile);
const shareMountRoot = process.env.AEGIS_E2E_SHARE_MOUNT_ROOT ?? "/mnt/user";
// SMB is reached over the network like any client; the staging sshd refuses port forwarding.
const smbHost = new URL(base).hostname;

const allowed = new Set(
  (process.env.AEGIS_E2E_ALLOWED_DISKS ?? "/dev/sdb,/dev/sdc,/dev/sdd,/dev/sde,/dev/sdf,/dev/sdg").split(","),
);
const dataDevice = process.env.AEGIS_E2E_DATA_DISK ?? "/dev/sdb";
const evidence: E2EEvidence = { base, dataDevice, steps: [], ok: false };
let cookie = "";
let testShareName = "";
let testShareCreated = false;
let testUserName = "";
let testUserPassword = "";
let testUserCreated = false;
let testUserAuthFile = "";
let originalBackupRetentionDays: number | null = null;
let backupRetentionCleanupNeeded = false;
let fixtureDirectory = "";
let smbdStoppedForRecovery = false;

const username = process.env.AEGIS_E2E_USERNAME;
const password = process.env.AEGIS_E2E_PASSWORD;
if (!username || !password) {
  throw new Error("AEGIS_E2E_USERNAME and AEGIS_E2E_PASSWORD are required");
}

const record = (step: string, detail: Record<string, unknown> = {}): void => {
  evidence.steps.push({ step, at: new Date().toISOString(), ...detail });
  console.log(`[e2e] ${step}`, detail);
};

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<ApiResult<T>> {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(options.body);
  }

  const response = await fetch(base + path, {
    method: options.method,
    headers,
    body,
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} -> ${response.status}: ${text}`);
  }
  return { response, body: parsed as T };
}

async function waitFor<T>(
  getValue: () => Promise<T | null | undefined>,
  label: string,
  timeoutMs = 120_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await getValue();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function runSmbClient(shareName: string, commands: string, authFile?: string, timeoutMs = 30_000): Promise<{ ok: boolean; output: string }> {
  const authArgs = authFile ? ["-A", authFile] : ["-N"];
  try {
    const { stdout, stderr } = await execFileAsync(
      "smbclient",
      [`//${smbHost}/${shareName}`, ...authArgs, "-c", commands],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
    );
    return { ok: true, output: `${stdout}${stderr}` };
  } catch (error: unknown) {
    const failure = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${failure.stdout ?? ""}${failure.stderr ?? failure.message ?? String(error)}` };
  }
}

function runSsh(command: string): Promise<void> {
  const host = process.env.AEGIS_STAGING_HOST;
  const deployUser = process.env.DEPLOY_USER;
  const home = process.env.HOME;
  assert(host && deployUser && home, "staging SSH environment is incomplete");
  return execFileAsync(
    "ssh",
    ["-i", path.join(home, ".ssh", "aegis-staging"), "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes", `${deployUser}@${host}`, command],
    { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
  ).then(() => undefined);
}

async function runNfsClient(shareName: string): Promise<void> {
  const host = process.env.AEGIS_STAGING_HOST;
  const deployUser = process.env.DEPLOY_USER;
  const home = process.env.HOME;
  assert(host && deployUser && home, "staging SSH environment is incomplete");
  assert(/^\/[A-Za-z0-9/_-]+$/.test(shareMountRoot) && !shareMountRoot.split("/").includes(".."), "unsafe NFS share mount root");
  const helper = await readFile("tools/ci/e2e-staging-nfs-client.sh", "utf8");
  const child = spawn("ssh", [
    "-i", path.join(home, ".ssh", "aegis-staging"),
    "-o", "IdentitiesOnly=yes",
    "-o", "StrictHostKeyChecking=yes",
    `${deployUser}@${host}`,
    `timeout --signal=TERM --kill-after=10s 150s sudo -n bash -s -- ${shareName} ${shareMountRoot}`,
  ], { timeout: 180_000, killSignal: "SIGTERM" });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
  const result = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`NFS client helper exited ${code}: ${stderr || stdout}`));
    });
  });
  child.stdin.end(helper);
  await result;
  record("nfs-client-roundtrip-and-acl", { share: shareName, output: `${stdout}${stderr}`.trim() });
}

async function verifyShareClients(shareName: string, localFixture: string, userName: string, authFile: string): Promise<void> {
  const guest = await waitForPrivateSmbGuestDenial((timeoutMs) => runSmbClient(shareName, "ls", undefined, timeoutMs));
  record("private-smb-guest-denied", { share: shareName, attempts: guest.attempts });
  const writable = await runSmbClient(shareName, `put ${localFixture} e2e-probe.txt; get e2e-probe.txt ${localFixture}.smb`, authFile);
  assert(writable.ok, `SMB read/write failed for ACL user ${userName}: ${writable.output}`);
  const smbRead = await readFile(`${localFixture}.smb`, "utf8");
  assert(smbRead === "aegis-staging-protocol-roundtrip\n", "SMB client read did not match uploaded fixture");
  record("smb-client-roundtrip", { share: shareName, access: "read-write" });
  await runNfsClient(shareName);
}

async function verifyReadOnlySmb(shareName: string, localFixture: string, authFile: string): Promise<void> {
  const read = await runSmbClient(shareName, `get e2e-probe.txt ${localFixture}.readonly`, authFile);
  assert(read.ok, `SMB read-only principal could not read: ${read.output}`);
  assert(await readFile(`${localFixture}.readonly`, "utf8") === "aegis-staging-protocol-roundtrip\n", "SMB read-only read content differed");
  const write = await runSmbClient(shareName, `put ${localFixture} e2e-denied.txt`, authFile);
  assert(!write.ok && /NT_STATUS_ACCESS_DENIED/i.test(write.output), `SMB read-only principal was allowed to write: ${write.output}`);
  record("smb-read-only-acl", { share: shareName });
}

try {
  assert(allowed.has(dataDevice), `refusing non-allowlisted E2E disk ${dataDevice}`);
  assert(dataDevice !== "/dev/sda", "OS disk /dev/sda is forbidden");

  const health = await api<{ ok?: boolean; commit?: string }>("/api/health");
  assert(health.body?.ok === true, "health is not ok");
  if (process.env.CI_COMMIT_SHA) {
    assert(health.body.commit === process.env.CI_COMMIT_SHA, `staging runs ${health.body.commit}, not this pipeline`);
  }
  record("health", health.body);

  const auth = await api<{ configured?: boolean }>("/api/auth/status");
  assert(auth.body?.configured === true, "staging admin account must already be configured");

  const login = await api<{ username?: string }>("/api/auth/login", {
    method: "POST",
    body: { username, password },
  });
  cookie = login.response.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert(cookie, "auth login returned no session cookie");
  record("auth-login", { username });

  const available = await api<Disk[]>("/api/disks/available");
  assert(Array.isArray(available.body), "available disks response is not an array");
  const candidate = available.body.find((disk) => disk.device === dataDevice);
  assert(candidate, `${dataDevice} is not available to AEGIS`);
  assert(candidate.model === "Virtual disk", `${dataDevice} is not reported as a Virtual disk`);
  record("disk-discovery", {
    available: available.body.map((disk) => ({ device: disk.device, model: disk.model, sizeKb: disk.sizeKb })),
  });

  await api("/api/disks/1/add", { method: "POST", body: { device: dataDevice, autoStart: false } });
  record("disk-assigned", { slot: 1, device: dataDevice });

  await api("/api/array/start", { method: "POST", body: {} });
  await waitFor(async () => {
    const status = (await api<Status>("/api/status")).body;
    return status.array?.state === "STARTED" ? status : null;
  }, "array STARTED");
  record("array-started");

  await waitFor(async () => {
    const status = (await api<Status>("/api/status")).body;
    return status.resync?.active ? null : status;
  }, "clear/resync completion");

  await api("/api/disks/1/format", { method: "POST", body: { force: true } });
  record("disk-formatted", { slot: 1, filesystem: "xfs" });
  await api("/api/disks/1/mount", { method: "POST", body: {} });

  const slotOneMountpoint = (label: string): Promise<string> => waitFor(async () => {
    const status = (await api<Status>("/api/status")).body;
    const disk = status.disks?.find((candidateDisk) => candidateDisk.slot === 1);
    const mountpoint = disk?.filesystem?.mountpoint;
    return mountpoint && mountpoint !== "unmounted" ? mountpoint : null;
  }, label);
  const mountpoint = await slotOneMountpoint("slot 1 mounted");
  record("disk-mounted", { mountpoint });

  for (const [method, route] of [["GET", "/api/browse"], ["GET", "/api/browse/suggest"], ["GET", "/api/browse/download"], ["POST", "/api/browse/upload"]]) {
    const { status } = await fetch(base + route, { method, headers: { cookie } });
    assert(status === 404, `removed route ${method} ${route} -> ${status}, expected 404`);
  }
  record("file-manager-routes-removed");

  await runSsh("sudo -n systemctl stop smbd.service");
  smbdStoppedForRecovery = true;
  record("smbd-stopped-for-recovery");
  testShareName = `aegis-e2e-${randomUUID().slice(0, 12)}`;
  fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), "aegis-staging-protocols-"));
  const smbFixture = path.join(fixtureDirectory, "smb-probe.txt");
  await writeFile(smbFixture, "aegis-staging-protocol-roundtrip\n", "utf8");
  testShareCreated = true;
  await api("/api/shares", {
    method: "POST",
    body: {
      name: testShareName,
      disks: [1],
      allocationMethod: "single-disk",
      protocols: ["smb", "nfs"],
      smb: { public: false },
      nfs: { allowedHosts: ["127.0.0.1"], readOnly: false },
    },
  });
  await runSsh("sudo -n systemctl is-active --quiet smbd.service");
  smbdStoppedForRecovery = false;
  record("smbd-started-by-share-sync");
  record("protocol-share-created", { share: testShareName, diskSlot: 1 });
  await verifyShareVisibleInUi({ base, username, password, shareName: testShareName });
  record("browser-login-and-share-visible", { share: testShareName, route: "/shares" });
  testUserName = `aegise2e_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  testUserPassword = randomBytes(24).toString("base64url");
  testUserCreated = true;
  await createUserAndSetShareAccessInUi({
    base,
    username,
    password,
    shareName: testShareName,
    testUsername: testUserName,
    testPassword: testUserPassword,
  });
  record("browser-user-created-and-read-write-access-saved", { share: testShareName, username: testUserName });
  const settings = await api<{ backupSchedule?: { retentionDays?: number } }>("/api/settings");
  const retentionDays = settings.body.backupSchedule?.retentionDays;
  assert(Number.isInteger(retentionDays) && Number(retentionDays) >= 1, "backup retention fixture must be a positive integer");
  originalBackupRetentionDays = Number(retentionDays);
  backupRetentionCleanupNeeded = true;
  await verifyBackupRetentionAutosaveInUi({ base, username, password });
  await verifyOperationalRetentionAutosaveInUi({ base, username, password });
  await verifyBootBenchmarkRemovedAndDataBenchmarkPreservedInUi({ base, username, password });
  await verifyManualUpdateCheckInUi({ base, username, password });
  backupRetentionCleanupNeeded = false;
  record("browser-operational-retention-autosave-persisted-and-restored");
  record("browser-backup-retention-autosave-persisted-and-restored");
  testUserAuthFile = path.join(fixtureDirectory, "smb-auth.txt");
  await writeFile(testUserAuthFile, `username = ${testUserName}\npassword = ${testUserPassword}\ndomain = WORKGROUP\n`, { mode: 0o600 });
  await verifyShareClients(testShareName, smbFixture, testUserName, testUserAuthFile);
  await setShareAccessInUi({
    base,
    username,
    password,
    shareName: testShareName,
    testUsername: testUserName,
    permission: "read-only",
  });
  record("browser-read-only-access-saved-and-persisted", { share: testShareName, username: testUserName });
  await verifyReadOnlySmb(testShareName, smbFixture, testUserAuthFile);

  await api("/api/array/stop", { method: "POST", body: { stopContainers: false } });
  record("array-stopped");
  await api("/api/array/start", { method: "POST", body: {} });
  await waitFor(async () => {
    const status = (await api<Status>("/api/status")).body;
    return status.array?.state === "STARTED" ? status : null;
  }, "array restarted");
  assert(await slotOneMountpoint("slot 1 remounted") === mountpoint, "slot 1 mountpoint changed after restart");
  record("persistence-after-restart");

  await verifyReadOnlySmb(testShareName, smbFixture, testUserAuthFile);
  await runNfsClient(testShareName);
  await verifyHostAdministrationRemovedAndServicesInUi({ base, username, password });
  record("browser-host-controls-removed-and-smb-service-restarted");

  await runSsh("sudo -n systemctl restart aegis.service");
  cookie = "";
  await waitFor(async () => {
    // `systemctl restart` returns before the server listens: a refused connection means "not yet".
    const response = await fetch(base + "/api/health").catch(() => null);
    if (!response?.ok) return null;
    const body = await response.json() as { ok?: boolean; commit?: string };
    return body.ok === true ? body : null;
  }, "AEGIS service restart");
  const restartedLogin = await api<{ username?: string }>("/api/auth/login", {
    method: "POST",
    body: { username, password },
  });
  cookie = restartedLogin.response.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert(cookie, "auth login after service restart returned no session cookie");
  const shares = await api<Array<{ name: string; protocols: string[]; access?: { users?: Record<string, string> } }>>("/api/shares");
  const persistedShare = shares.body.find((share) => share.name === testShareName);
  assert(persistedShare?.protocols.includes("smb") && persistedShare.protocols.includes("nfs"), "test share did not persist after service restart");
  assert(persistedShare.access?.users?.[testUserName] === "read-only", "SMB ACL did not persist after service restart");
  record("share-and-acl-after-service-restart", { share: testShareName, smbPermission: "read-only" });
  await verifyReadOnlySmb(testShareName, smbFixture, testUserAuthFile);
  await runNfsClient(testShareName);

  await api("/api/array/stop", { method: "POST", body: { stopContainers: false } });
  record("final-array-stop");
  evidence.ok = true;
} catch (error: unknown) {
  evidence.ok = false;
  evidence.error = error instanceof Error ? error.message : String(error);
  console.error(`[e2e] FAIL: ${evidence.error}`);
  process.exitCode = 1;
} finally {
  if (smbdStoppedForRecovery) {
    try {
      await runSsh("sudo -n systemctl start smbd.service");
      record("smbd-restored-after-test");
    } catch (error: unknown) {
      const message = `SMB service cleanup failed: ${error instanceof Error ? error.message : String(error)}`;
      evidence.ok = false;
      evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}${message}`;
      console.error(`[e2e] ${message}`);
      process.exitCode = 1;
    }
  }
  if ((testShareCreated || testUserCreated) && !cookie) {
    try {
      await waitFor(async () => {
        const response = await fetch(base + "/api/health");
        return response.ok ? true : null;
      }, "AEGIS health for cleanup");
      const cleanupLogin = await api<{ username?: string }>("/api/auth/login", {
        method: "POST",
        body: { username, password },
      });
      cookie = cleanupLogin.response.headers.get("set-cookie")?.split(";")[0] ?? "";
    } catch (error: unknown) {
      console.error(`[e2e] cleanup login failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (cookie && testUserCreated) {
    try {
      const response = await fetch(base + `/api/users/${encodeURIComponent(testUserName)}`, {
        method: "DELETE",
        headers: { cookie },
      });
      if (!response.ok && response.status !== 404) {
        const message = `DELETE test user -> ${response.status}: ${await response.text()}`;
        evidence.ok = false;
        evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}user cleanup failed: ${message}`;
        console.error(`[e2e] user cleanup failed: ${message}`);
        process.exitCode = 1;
      } else {
        record("protocol-user-cleaned", { username: testUserName });
      }
    } catch (error: unknown) {
      evidence.ok = false;
      evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}user cleanup failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[e2e] user cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  }
  if (cookie && testShareCreated) {
    try {
      const response = await fetch(base + `/api/shares/${encodeURIComponent(testShareName)}`, {
        method: "DELETE",
        headers: { cookie },
      });
      if (!response.ok && response.status !== 404) {
        const message = `DELETE test share -> ${response.status}: ${await response.text()}`;
        evidence.ok = false;
        evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}share cleanup failed: ${message}`;
        console.error(`[e2e] share cleanup failed: ${message}`);
        process.exitCode = 1;
      } else {
        record("protocol-share-cleaned", { share: testShareName });
      }
    } catch (error: unknown) {
      evidence.ok = false;
      evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}share cleanup failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[e2e] share cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  }
  if (cookie && backupRetentionCleanupNeeded && originalBackupRetentionDays !== null) {
    try {
      await api("/api/settings", {
        method: "PUT",
        body: { backupSchedule: { retentionDays: originalBackupRetentionDays } },
      });
      record("backup-retention-restored-by-fixture-cleanup");
    } catch (error: unknown) {
      const message = `Backup retention cleanup failed: ${error instanceof Error ? error.message : String(error)}`;
      evidence.ok = false;
      evidence.error = `${evidence.error ? `${evidence.error}; ` : ""}${message}`;
      console.error(`[e2e] ${message}`);
      process.exitCode = 1;
    }
  }
  if (fixtureDirectory) await rm(fixtureDirectory, { recursive: true, force: true });
  await mkdir("e2e-results", { recursive: true });
  await writeFile("e2e-results/staging-e2e.json", JSON.stringify(evidence, null, 2));
}
