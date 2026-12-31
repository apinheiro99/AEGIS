import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("public sharing UI and backend owners are absent", () => {
  for (const path of ["packages/public-share", "packages/share-server", "packages/backend/src/shareLinks", "packages/backend/src/routes/shareLinks.ts", "src/pages/LinksPage.tsx", "src/api/shareLinksApi.ts"]) {
    assert.equal(existsSync(new URL(`../../${path}`, import.meta.url)), false, path);
  }
  assert.doesNotMatch(read("src/App.tsx"), /LinksPage|path="\/links"/);
  assert.doesNotMatch(read("packages/backend/src/index.ts"), /shareLinksRouter|ShareLinkRpcServer/);
});

test("update API identifies the application as aegis and keeps nonraid for the external driver", () => {
  const types = read("src/types/updateApi.ts");
  const route = read("packages/backend/src/routes/update.ts");
  const service = read("packages/backend/src/update/service.ts");
  assert.match(types, /'nonraid'\s*\|\s*'aegis'/);
  assert.match(route, /aegis:\s*'AEGIS'/);
  assert.match(service, /aegis:\s*ComponentUpdateStatus/);
  for (const source of [types, route, service]) assert.doesNotMatch(source, /nonraidWebui|NONRAID_WEBUI/);
});

test("Samba writes AEGIS markers and installer accepts the previous marker pair", () => {
  const template = read("tools/config/smb.conf");
  const applier = read("packages/backend/src/shares/applier/realApplier.ts");
  const installer = read("tools/install-webui.sh");
  assert.match(template, /aegis:managed-shares:begin/);
  assert.match(applier, /aegis:managed-shares:begin/);
  assert.match(installer, /aegis:managed-shares:begin/);
  assert.match(installer, /nonraid-webui:managed-shares:begin/);
});

test("legacy state migration keeps its source path and proves copied state", () => {
  const migration = read("tools/ci/migrate-legacy-state.sh");
  const regression = read("tools/tests/migration-state.sh");
  assert.match(migration, /\/var\/lib\/nonraid-webui:\/var\/lib\/aegis/);
  assert.match(regression, /important state/);
  assert.match(regression, /cmp .*nonraid-webui.*aegis/);
  assert.doesNotMatch(migration, /nonraid-share-server|aegis-share-server/);
});
