import assert from "node:assert/strict";
import { test } from "node:test";
import { waitForPrivateSmbGuestDenial } from "../ci/e2e-staging-smb-readiness.mjs";

const denied = { ok: false, output: "tree connect failed: NT_STATUS_ACCESS_DENIED\n" };
const reset = { ok: false, output: "protocol negotiation failed: NT_STATUS_CONNECTION_RESET\n" };

test("waits through a connection reset for the real guest denial result", async () => {
  const results = [reset, denied];
  let calls = 0;
  const probeTimeouts = [];

  const result = await waitForPrivateSmbGuestDenial(async (probeTimeoutMs) => {
    probeTimeouts.push(probeTimeoutMs);
    return results[calls++];
  }, {
    timeoutMs: 1_000,
    intervalMs: 0,
  });

  assert.equal(calls, 2);
  assert.ok(probeTimeouts.every((timeout) => timeout > 0 && timeout <= 1_000));
  assert.deepEqual(result, { attempts: 2, denied: true });
});

test("fails immediately when a guest session succeeds", async () => {
  let calls = 0;

  await assert.rejects(
    waitForPrivateSmbGuestDenial(async () => {
      calls += 1;
      return { ok: true, output: "smb: \\>" };
    }),
    /private SMB share unexpectedly allowed guest/,
  );
  assert.equal(calls, 1);
});

test("fails immediately on an error other than the observed transient reset", async () => {
  let calls = 0;

  await assert.rejects(
    waitForPrivateSmbGuestDenial(async () => {
      calls += 1;
      return { ok: false, output: "tree connect failed: NT_STATUS_LOGON_FAILURE" };
    }),
    /private SMB guest probe failed:.*NT_STATUS_LOGON_FAILURE/,
  );
  assert.equal(calls, 1);
});

test("fails at a finite deadline and preserves the last connection error", async () => {
  let calls = 0;
  const probeTimeouts = [];

  await assert.rejects(
    waitForPrivateSmbGuestDenial(async (probeTimeoutMs) => {
      calls += 1;
      probeTimeouts.push(probeTimeoutMs);
      return reset;
    }, { timeoutMs: 5, intervalMs: 1 }),
    /timed out waiting for private SMB guest denial:.*NT_STATUS_CONNECTION_RESET/,
  );
  assert.ok(calls > 0 && calls < 100, `unexpected retry count: ${calls}`);
  assert.ok(probeTimeouts.every((timeout) => timeout > 0 && timeout <= 5));
});
