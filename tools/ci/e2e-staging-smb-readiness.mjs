const TRANSIENT_PROTOCOL_RESET = /protocol negotiation failed:\s*NT_STATUS_CONNECTION_RESET\b/i;
const ACCESS_DENIED = /NT_STATUS_ACCESS_DENIED\b/i;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function waitForPrivateSmbGuestDenial(probe, { timeoutMs = 30_000, intervalMs = 250 } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError("SMB guest-denial timeout must be a positive finite number");
  }
  if (!Number.isFinite(intervalMs) || intervalMs < 0) {
    throw new RangeError("SMB readiness interval must be a non-negative finite number");
  }

  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  let lastOutput = "";

  while (true) {
    const remainingBeforeProbeMs = deadline - Date.now();
    if (attempts > 0 && remainingBeforeProbeMs <= 0) {
      throw new Error(`timed out waiting for private SMB guest denial: ${lastOutput}`);
    }

    const result = await probe(Math.max(1, remainingBeforeProbeMs));
    attempts += 1;
    lastOutput = result.output;

    if (result.ok) {
      throw new Error(`private SMB share unexpectedly allowed guest: ${result.output}`);
    }
    if (ACCESS_DENIED.test(result.output)) {
      if (Date.now() >= deadline) {
        throw new Error(`timed out waiting for private SMB guest denial: ${lastOutput}`);
      }
      return { attempts, denied: true };
    }
    if (!TRANSIENT_PROTOCOL_RESET.test(result.output)) {
      throw new Error(`private SMB guest probe failed: ${result.output}`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`timed out waiting for private SMB guest denial: ${lastOutput}`);
    }

    await delay(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
  }
}
