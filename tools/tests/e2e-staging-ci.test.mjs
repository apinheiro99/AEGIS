import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ci = readFileSync(new URL("../../.gitlab-ci.yml", import.meta.url), "utf8");
const jobStart = ci.indexOf('"E2E Staging":');
const jobEnd = ci.indexOf("\n# Delivery order on main", jobStart);
assert.notEqual(jobStart, -1, "E2E Staging job must exist");
assert.notEqual(jobEnd, -1, "E2E Staging job must end before release ordering");

const job = ci.slice(jobStart, jobEnd);
const scriptStart = job.indexOf("  script:\n");
const scriptEnd = job.indexOf("\n  after_script:", scriptStart);
assert.notEqual(scriptStart, -1, "E2E Staging script must exist");
assert.notEqual(scriptEnd, -1, "E2E Staging script must end before after_script");
const script = job.slice(scriptStart, scriptEnd);
const ui = readFileSync(new URL("../ci/e2e-staging-ui.mjs", import.meta.url), "utf8");
const runner = readFileSync(new URL("../ci/e2e-staging.ts", import.meta.url), "utf8");

test("staging E2E installs locked Node dependencies before Playwright runs", () => {
  const dependencyInstall = script.indexOf("npm ci --cache .npm --prefer-offline --no-audit --no-fund");
  const browserInstall = script.indexOf("npx playwright install --with-deps chromium");
  const e2eRunner = script.indexOf("node --experimental-strip-types tools/ci/e2e-staging.ts");

  assert.ok(dependencyInstall >= 0, "the job must install its root lockfile dependencies");
  assert.ok(browserInstall > dependencyInstall, "Playwright browser setup must follow npm ci");
  assert.ok(e2eRunner > browserInstall, "the real E2E runner must follow browser setup");
});

test("staging E2E checks real update releases through Settings without applying them", () => {
  assert.match(ui, /verifyManualUpdateCheckInUi/);
  assert.match(ui, /Check for updates/);
  assert.match(ui, /waitForResponse\(/, "the browser must await the real manual check response");
  assert.match(ui, /\/api\/update\/check/, "the browser must exercise the manual check endpoint");
  assert.match(ui, /checkedAt/, "the browser must verify the returned check timestamp");
  assert.match(ui, /locator\('\.toggle-row__title'\)/, "the browser must target the rendered status title rows");
  assert.match(ui, /hasText: 'AEGIS'/, "the AEGIS title row must be selected by its label");
  assert.match(ui, /hasText: 'NonRAID driver'/, "the NonRAID title row must be selected by its label");
  assert.match(ui, /aegisTitle\.waitFor\(\{ state: 'visible' \}\)/, "the AEGIS status row must render before it is counted");
  assert.match(ui, /nonraidTitle\.waitFor\(\{ state: 'visible' \}\)/, "the NonRAID status row must render before it is counted");
  assert.doesNotMatch(ui, /getByText\('AEGIS', \{ exact: true \}\)/, "the composed title includes its nested status badge");
  assert.doesNotMatch(ui, /waitFor\(\{\s*state:\s*['"]enabled['"]\s*\}\)/, "enabled is not a locator.waitFor state");
  assert.match(ui, /\/api\/update\/apply/);
  assert.match(runner, /await verifyManualUpdateCheckInUi\(\{ base, username, password \}\)/);
});

test("staging E2E checks boot benchmark removal and preserves the data benchmark", () => {
  assert.match(ui, /verifyBootBenchmarkRemovedAndDataBenchmarkPreservedInUi/);
  assert.match(ui, /\.disk-card--boot/);
  assert.match(ui, /\.disk-card--data/);
  assert.match(ui, /\/api\/system\/boot-disk\/benchmark\/read/);
  assert.match(ui, /\/api\/system\/boot-disk\/benchmark\/write/);
  assert.match(runner, /await verifyBootBenchmarkRemovedAndDataBenchmarkPreservedInUi\(\{ base, username, password \}\)/);
});

test("staging E2E verifies retention autosave through the real Settings UI and restores values", () => {
  assert.match(ui, /verifyOperationalRetentionAutosaveInUi/);
  assert.match(ui, /getByLabel\('Metrics \(days\)'/);
  assert.match(ui, /getByLabel\('Activity \(days\)'/);
  assert.match(ui, /getByLabel\('System logs \(days\)'/);
  assert.match(ui, /getByLabel\('Maximum journal size \(GB, optional\)'/);
  assert.match(ui, /const saveRetentionField = async \(field, key, inputValue, expectedValue\) =>/);
  assert.match(ui, /patch\?\.retention\?\.\[key\] === expectedValue/, "operational retention must match its own API payload field");
  assert.match(ui, /await saveRetentionField\(field, key/);
  assert.match(ui, /await saveRetentionField\(field, key, original\[name\], expectedValue\)/);
  assert.match(ui, /await page\.reload\(\)/);
  assert.match(ui, /finally\s*\{/);
  assert.match(ui, /retention cleanup did not restore its original value/);
  assert.doesNotMatch(ui, /page\.route\(/, "retention browser behavior must use the real API path");
  assert.match(runner, /await verifyOperationalRetentionAutosaveInUi\(\{ base, username, password \}\)/);
});

test("staging E2E synchronizes backup retention with its real settings response", () => {
  const backupStart = ui.indexOf("export async function verifyBackupRetentionAutosaveInUi");
  const operationalStart = ui.indexOf("export async function verifyOperationalRetentionAutosaveInUi", backupStart);
  assert.ok(backupStart >= 0, "backup retention browser flow must exist");
  assert.ok(operationalStart > backupStart, "backup retention flow must end before operational retention flow");
  const backup = ui.slice(backupStart, operationalStart);
  assert.match(backup, /backupSchedule\?\.retentionDays/, "backup save must match its own API payload field");
  assert.match(backup, /await saveSettingsPatch\(page, retention, String\(changed\)/, "the edited value must wait for its matching real save");
  assert.match(backup, /await saveSettingsPatch\(page, restore, String\(original\)/, "restoration must wait for its matching real save");
  assert.match(ui, /const saveSettingsPatch = async/);
  const saveWaitStart = ui.indexOf("const saveSettingsPatch = async");
  const saveWaitEnd = ui.indexOf("\n}", saveWaitStart);
  const saveWait = ui.slice(saveWaitStart, saveWaitEnd);
  assert.match(saveWait, /page\.waitForResponse\(/, "register the real response waiter before field.fill");
  assert.match(saveWait, /request\.method\(\) !== ['"]PUT['"]/);
  assert.match(saveWait, /\/api\/settings/);
  assert.match(saveWait, /response\.ok\(\)/, "a matching response must succeed");
  assert.match(runner, /await verifyBackupRetentionAutosaveInUi\(\{ base, username, password \}\)/);
  assert.doesNotMatch(backup, /page\.route\(/, "backup retention must use the real API path");
});

test("staging E2E waits for hydrated retention values after reload", () => {
  const backupStart = ui.indexOf("export async function verifyBackupRetentionAutosaveInUi");
  const operationalStart = ui.indexOf("export async function verifyOperationalRetentionAutosaveInUi", backupStart);
  const manualUpdateStart = ui.indexOf("export async function verifyManualUpdateCheckInUi", operationalStart);
  const backup = ui.slice(backupStart, operationalStart);
  const operational = ui.slice(operationalStart, manualUpdateStart);

  assert.match(backup, /const retention = await waitForBackupRetentionInput\(page\)/, "backup's initial value must be populated before capture");
  assert.match(backup, /waitForBackupRetentionInput\(page,\s*changed\)/, "backup reload must wait for the exact saved value");
  assert.match(backup, /await waitForBackupRetentionInput\(page,\s*original\)/, "backup cleanup must wait for the restored value");
  assert.match(operational, /await waitForRetentionValues\(\);\s*const original =/, "operational fields must be populated before capture");
  assert.match(operational, /expectedValues/, "operational reload must define expected persisted values");
  assert.match(operational, /input\.value\s*===\s*expectedValues\[index\]/, "operational reload must wait until every input is hydrated");
  assert.match(operational, /await page\.waitForFunction\([\s\S]*expectedValues/, "value readiness must use a retrying browser wait");
  assert.match(operational, /await waitForRetentionValues\(Object\.values\(original\)\)/, "operational cleanup must wait for restored values");
  assert.match(operational, /original\[name\] === '' \? null : Math\.round\(Number\(original\[name\]\) \* 1024 \*\* 3\)/, "nonblank max size must match the persisted byte value during restoration");
  assert.doesNotMatch(operational, /every\(\(input\) => !input\.disabled\)\);\s*assert\.equal\(await fields\.metrics\.inputValue\(\)/, "enabled controls alone do not prove hydrated values");
});
