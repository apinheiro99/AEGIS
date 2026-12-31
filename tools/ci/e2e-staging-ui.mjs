import assert from "node:assert/strict";
import { chromium } from "playwright";

async function withAuthenticatedPage({ base, username, password }, verify) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ locale: "en-US" });
    try {
      const page = await context.newPage();
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("link", { name: "Pools", exact: true }).waitFor({ state: "visible" });
      await verify(page);
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

export async function verifyShareVisibleInUi({ base, username, password, shareName }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole("link", { name: "Pools", exact: true }).click();
    await page.getByText(shareName, { exact: true }).waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).pathname, "/shares");
  });
}

export async function verifyHostAdministrationRemovedAndServicesInUi({ base, username, password }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    const about = page.locator('[data-section-id="about"]');
    await about.waitFor({ state: "visible" });
    assert.equal(await about.locator("input").count(), 0, "About must not expose a hostname editor");
    assert.equal(await about.locator("select").count(), 1, "About must retain only the application time-format selector");
    assert.equal(await about.getByText("Reboot system", { exact: true }).count(), 0, "About must not expose host reboot");
    for (const [method, route] of [
      ["GET", "/api/system/timezones"],
      ["PUT", "/api/system/hostname"],
      ["PUT", "/api/system/timezone"],
      ["POST", "/api/system/reboot"],
    ]) {
      const status = await page.evaluate(async ({ method, route }) => (await fetch(route, { method })).status, { method, route });
      assert.equal(status, 404, `${method} ${route} must be removed`);
    }

    await page.getByRole("button", { name: "Services", exact: true }).click();
    const services = page.locator('[data-section-id="services"]');
    const rows = services.locator(".toggle-row__title");
    assert.deepEqual(await rows.allTextContents(), ["SMB Sharing", "NFS Sharing"]);
    const smb = services.locator(".toggle-row").filter({ hasText: "SMB Sharing" });
    assert.equal(await smb.getByText("Running", { exact: true }).count(), 1, "SMB must be active before the service-control test");
    try {
      await smb.getByRole("button", { name: "Stop", exact: true }).click();
      await smb.getByText("Stopped", { exact: true }).waitFor({ state: "visible" });
      await smb.getByRole("button", { name: "Start", exact: true }).click();
      await smb.getByText("Running", { exact: true }).waitFor({ state: "visible" });
    } finally {
      const serviceStates = await page.evaluate(async () => fetch("/api/services").then((response) => response.json()));
      const smbState = serviceStates.find(({ id }) => id === "smb")?.state;
      if (smbState !== "active") {
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.getByRole("button", { name: "Services", exact: true }).click();
        const restoredSmb = page.locator('[data-section-id="services"] .toggle-row').filter({ hasText: "SMB Sharing" });
        await restoredSmb.getByRole("button", { name: "Start", exact: true }).click();
        await restoredSmb.getByText("Running", { exact: true }).waitFor({ state: "visible" });
      }
    }
    assert.deepEqual(await rows.allTextContents(), ["SMB Sharing", "NFS Sharing"]);
  });
}

export async function verifyBootBenchmarkRemovedAndDataBenchmarkPreservedInUi({ base, username, password }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole("link", { name: "Disks", exact: true }).click();
    const bootCard = page.locator(".disk-card--boot");
    await bootCard.waitFor({ state: "visible" });
    await bootCard.click();
    await page.locator(".detail-panel").waitFor({ state: "visible" });
    assert.equal(await page.getByText("Benchmark", { exact: true }).count(), 0, "boot disk detail must not expose a benchmark");
    assert.equal(await page.getByRole("button", { name: "Run Benchmark", exact: true }).count(), 0);

    for (const route of ["/api/system/boot-disk/benchmark/read", "/api/system/boot-disk/benchmark/write"]) {
      const status = await page.evaluate(async (path) => (await fetch(path, { method: "POST" })).status, route);
      assert.equal(status, 404, `${route} must be removed`);
    }

    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator(".detail-panel").waitFor({ state: "hidden" });
    await page.locator(".disk-card--data").first().click();
    await page.locator(".detail-panel").waitFor({ state: "visible" });
    assert.equal(await page.getByText("Benchmark", { exact: true }).count(), 1, "data disk benchmark must remain available");
    assert.equal(await page.getByRole("button", { name: "Run Benchmark", exact: true }).count(), 1);
  });
}

async function setSharePermissionInUi(page, shareName, permissionValue) {
  const accessRow = page.locator(".access-row").filter({ hasText: shareName });
  const permission = accessRow.getByRole("combobox");
  await permission.waitFor({ state: "visible" });
  await permission.selectOption(permissionValue);
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByText("Changes saved.", { exact: true }).waitFor({ state: "visible" });
  assert.equal(await permission.inputValue(), permissionValue);
}

async function openUserAccess(page, testUsername) {
  await page.getByRole("link", { name: "Sharing", exact: true }).click();
  const userCard = page.locator(".list-card").filter({ hasText: testUsername });
  await userCard.getByRole("button", { name: "Manage", exact: true }).click();
  return { userCard, panel: page.locator(".detail-panel") };
}

export async function createUserAndSetShareAccessInUi({
  base,
  username,
  password,
  shareName,
  testUsername,
  testPassword,
}) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole("link", { name: "Sharing", exact: true }).click();
    await page.getByRole("button", { name: "Add User", exact: true }).click();
    await page.getByLabel("Username", { exact: true }).fill(testUsername);
    await page.getByLabel("Password", { exact: true }).fill(testPassword);
    await page.getByLabel("Confirm password", { exact: true }).fill(testPassword);
    await page.getByRole("button", { name: "Create User", exact: true }).click();

    const { userCard, panel } = await openUserAccess(page, testUsername);
    await setSharePermissionInUi(page, shareName, "read-write");
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await userCard.getByRole("button", { name: "Manage", exact: true }).click();
    const persistedPermission = page.locator(".access-row").filter({ hasText: shareName }).getByRole("combobox");
    await persistedPermission.waitFor({ state: "visible" });
    assert.equal(await persistedPermission.inputValue(), "read-write");
  });
}

export async function setShareAccessInUi({ base, username, password, shareName, testUsername, permission }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    const { panel } = await openUserAccess(page, testUsername);
    await setSharePermissionInUi(page, shareName, permission);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await openUserAccess(page, testUsername);
    const persistedPermission = page.locator(".access-row").filter({ hasText: shareName }).getByRole("combobox");
    await persistedPermission.waitFor({ state: "visible" });
    assert.equal(await persistedPermission.inputValue(), permission);
  });
}

async function waitForBackupRetentionInput(page, expectedValue) {
  const retention = page.getByLabel("Delete backups after (days)", { exact: true });
  await retention.waitFor({ state: "visible" });
  await page.waitForFunction((expected) => {
    const input = document.querySelector('[data-section-id="backups"] input[type="number"]');
    if (!(input instanceof HTMLInputElement) || input.disabled) return false;
    return expected === undefined
      ? Number.isSafeInteger(input.valueAsNumber) && input.valueAsNumber >= 1
      : input.value === String(expected);
  }, expectedValue);
  assert.equal(await retention.isEnabled(), true, "backup retention input must be enabled");
  return retention;
}

async function setLocalBackupScheduleEnabled(page, enabled) {
  const toggle = page.getByRole("button", { name: "Automatic config backup", exact: true });
  const current = await toggle.getAttribute("aria-pressed");
  assert(current === "true" || current === "false", "automatic backup toggle must expose its pressed state");
  if ((current === "true") !== enabled) await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), String(enabled));
}

const saveSettingsPatch = async (page, field, inputValue, matchesPatch) => {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const request = candidate.request();
      if (new URL(candidate.url()).pathname !== "/api/settings" || request.method() !== "PUT") return false;
      try {
        return matchesPatch(request.postDataJSON());
      } catch {
        return false;
      }
    }),
    field.fill(inputValue),
  ]);
  assert(response.ok(), `saving settings failed with HTTP ${response.status()}`);
  await page.getByRole("status").filter({ hasText: /^Saved$/ }).waitFor({ state: "visible" });
};

export async function verifyBackupRetentionAutosaveInUi({ base, username, password }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Backups", exact: true }).click();
    const toggle = page.getByRole("button", { name: "Automatic config backup", exact: true });
    const initialPressed = await toggle.getAttribute("aria-pressed");
    assert(initialPressed === "true" || initialPressed === "false", "automatic backup toggle must expose its pressed state");
    const initiallyEnabled = initialPressed === "true";
    let original = null;

    try {
      await setLocalBackupScheduleEnabled(page, true);
      const retention = await waitForBackupRetentionInput(page);
      original = Number(await retention.inputValue());
      assert(Number.isSafeInteger(original) && original >= 1, "backup retention must start as a positive integer");
      const changed = original + 1;
      await saveSettingsPatch(page, retention, String(changed), (patch) => patch?.backupSchedule?.retentionDays === changed);
      await page.reload();
      await setLocalBackupScheduleEnabled(page, true);
      const persisted = await waitForBackupRetentionInput(page, changed);
      assert.equal(Number(await persisted.inputValue()), changed, "backup retention did not persist after reload");
    } finally {
      await page.goto(new URL("/settings#backups", base).toString(), { waitUntil: "domcontentloaded" });
      if (original !== null) {
        await setLocalBackupScheduleEnabled(page, true);
        const restore = await waitForBackupRetentionInput(page);
        if (Number(await restore.inputValue()) !== original) {
          await saveSettingsPatch(page, restore, String(original), (patch) => patch?.backupSchedule?.retentionDays === original);
        }
        await waitForBackupRetentionInput(page, original);
        assert.equal(Number(await restore.inputValue()), original, "backup retention cleanup did not restore the original value");
      }
      await setLocalBackupScheduleEnabled(page, initiallyEnabled);
    }
  });
}

export async function verifyOperationalRetentionAutosaveInUi({ base, username, password }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'System Logs', exact: true }).click();

    const fields = {
      metrics: page.getByLabel('Metrics (days)', { exact: true }),
      activity: page.getByLabel('Activity (days)', { exact: true }),
      systemLogs: page.getByLabel('System logs (days)', { exact: true }),
      maxSize: page.getByLabel('Maximum journal size (GB, optional)', { exact: true }),
    };
    for (const field of Object.values(fields)) await field.waitFor({ state: 'visible' });
    const waitForRetentionValues = async (expectedValues) => {
      await page.waitForFunction((expectedValues) => {
        const inputs = [...document.querySelectorAll('.retention-settings input')];
        if (inputs.length !== 4 || inputs.some((input) => input.disabled)) return false;
        if (expectedValues) return inputs.every((input, index) => input.value === expectedValues[index]);
        return inputs.slice(0, 3).every((input) => Number.isSafeInteger(input.valueAsNumber) && input.valueAsNumber >= 1)
          && (inputs[3].value === '' || (Number.isFinite(inputs[3].valueAsNumber) && inputs[3].valueAsNumber > 0));
      }, expectedValues);
    };
    await waitForRetentionValues();
    const original = {
      metrics: await fields.metrics.inputValue(),
      activity: await fields.activity.inputValue(),
      systemLogs: await fields.systemLogs.inputValue(),
      maxSize: await fields.maxSize.inputValue(),
    };
    const saveRetentionField = async (field, key, inputValue, expectedValue) => {
      await saveSettingsPatch(page, field, inputValue, (patch) => patch?.retention?.[key] === expectedValue);
    };

    try {
      for (const [name, field] of Object.entries({ metrics: fields.metrics, activity: fields.activity, systemLogs: fields.systemLogs })) {
        const previous = Number(original[name]);
        assert(Number.isSafeInteger(previous) && previous >= 1, `${name} retention must start as a positive integer`);
        const key = name === 'systemLogs' ? 'systemLogDays' : `${name}Days`;
        await saveRetentionField(field, key, String(previous + 1), previous + 1);
      }

      // Blank size is the real null contract: preserve systemd's existing size policy.
      if (original.maxSize !== '') {
        await saveRetentionField(fields.maxSize, 'systemLogMaxUseBytes', '', null);
      }
      await page.reload();
      await page.getByRole('button', { name: 'System Logs', exact: true }).waitFor({ state: 'visible' });
      await waitForRetentionValues([
        String(Number(original.metrics) + 1),
        String(Number(original.activity) + 1),
        String(Number(original.systemLogs) + 1),
        '',
      ]);
      assert.equal(await fields.metrics.inputValue(), String(Number(original.metrics) + 1));
      assert.equal(await fields.activity.inputValue(), String(Number(original.activity) + 1));
      assert.equal(await fields.systemLogs.inputValue(), String(Number(original.systemLogs) + 1));
      assert.equal(await fields.maxSize.inputValue(), '', 'blank journal size must persist as null');
    } finally {
      await page.goto(new URL('/settings#logs', base).toString(), { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'System Logs', exact: true }).click();
      await waitForRetentionValues();
      for (const [name, field] of Object.entries(fields)) {
        if (await field.inputValue() !== original[name]) {
          const key = name === 'maxSize' ? 'systemLogMaxUseBytes' : name === 'systemLogs' ? 'systemLogDays' : `${name}Days`;
          const expectedValue = name === 'maxSize'
            ? original[name] === '' ? null : Math.round(Number(original[name]) * 1024 ** 3)
            : Number(original[name]);
          await saveRetentionField(field, key, original[name], expectedValue);
        }
      }
      await waitForRetentionValues(Object.values(original));
      for (const [name, field] of Object.entries(fields)) {
        assert.equal(await field.inputValue(), original[name], `${name} retention cleanup did not restore its original value`);
      }
    }
  });
}

export async function verifyManualUpdateCheckInUi({ base, username, password }) {
  await withAuthenticatedPage({ base, username, password }, async (page) => {
    let applyRequests = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/update/apply') applyRequests += 1;
    });
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Update', exact: true }).click();
    const section = page.locator('[data-section-id="update"]');
    await section.waitFor({ state: 'visible' });
    const checkResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/update/check',
    );
    await section.getByRole('button', { name: 'Check for updates', exact: true }).click();
    const checkResponse = await checkResponsePromise;
    assert(checkResponse.ok(), `manual check failed with HTTP ${checkResponse.status()}`);
    const status = await checkResponse.json();
    assert(Number.isFinite(status.checkedAt), 'manual check did not return a check timestamp');
    const updateTitles = section.locator('.toggle-row__title');
    const aegisTitle = updateTitles.filter({ hasText: 'AEGIS' });
    const nonraidTitle = updateTitles.filter({ hasText: 'NonRAID driver' });
    await aegisTitle.waitFor({ state: 'visible' });
    await nonraidTitle.waitFor({ state: 'visible' });
    assert.equal(await aegisTitle.count(), 1, 'AEGIS update status is not visible');
    assert.equal(await nonraidTitle.count(), 1, 'NonRAID update status is not visible');
    assert.equal(applyRequests, 0, 'manual release check must not apply an update');
  });
}
