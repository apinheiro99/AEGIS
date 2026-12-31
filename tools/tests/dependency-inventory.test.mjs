// Contract for the dependency set: removed packages must not come back, required ones must stay.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const npmDeps = ["package.json", ...["backend", "shared"].map((p) => `packages/${p}/package.json`)]
  .flatMap((path) => {
    const pkg = JSON.parse(read(path));
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  });
// Package names passed to apt-get install, following line continuations.
const aptPackages = [...read("tools/install-webui.sh").replace(/\\\n/g, " ").matchAll(/apt-get install([^\n]*)/g)]
  .flatMap((match) => match[1].split(/\s+/));

test("removed dependencies stay removed", () => {
  const forbidden = /codemirror|simplewebauthn|otplib|qrcode|dockerode|adm-zip|fast-xml-parser|ansi_up|^commander$|^ink(-|$)/;
  assert.deepEqual(npmDeps.filter((name) => forbidden.test(name)), []);
  const apt = /^(rsync|btrfs-progs|docker.*|lxc.*|bridge-utils|tailscale|cloudflared|rclone|apprise|avahi.*|fd-find|gnupg|gpg)$/;
  assert.deepEqual(aptPackages.filter((name) => apt.test(name)), []);
});

test("required host packages are still installed", () => {
  const required = ["openssl", "dkms", "build-essential", "smartmontools", "hdparm", "hd-idle", "xfsprogs",
    "e2fsprogs", "parted", "acl", "curl", "git", "samba", "nfs-kernel-server"];
  assert.deepEqual(required.filter((name) => !aptPackages.includes(name)), []);
});

test("existing-host releases reconcile the ACL utility before activation", () => {
  const installer = read("tools/install-webui.sh");
  const release = read("tools/ci/install-release.sh");
  assert.match(installer, /SHORTCUTS=\([\s\S]*?ensure_acl_tools[\s\S]*?\)/);
  assert.match(release, /bash "\$APP\.new\/tools\/install-webui\.sh" --step ensure_acl_tools/);
});

test("existing-host releases reconcile Samba units through the host installer", () => {
  const installer = read("tools/install-webui.sh");
  const release = read("tools/ci/install-release.sh");
  assert.match(installer, /ensure_samba_services\(\)/);
  assert.match(installer, /SHORTCUTS=\([\s\S]*?ensure_samba_services[\s\S]*?\)/);
  const reconcile = release.indexOf('bash "$APP.new/tools/install-webui.sh" --step ensure_samba_services');
  const config = release.indexOf("\nensure_smb_conf\n", reconcile);
  assert.ok(reconcile >= 0 && config > reconcile, "Samba is reconciled before smb.conf is created or re-linked");
});

test("public sharing packages and service do not return", () => {
  const installer = read("tools/install-webui.sh");
  const systemd = read("tools/systemd/aegis.service");
  assert.doesNotMatch(installer, /share-server|public-share|SHARE_UNLOCK_SECRET|aegis-share/);
  assert.doesNotMatch(systemd, /share-rpc|RuntimeDirectory=aegis/);
});
