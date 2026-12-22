#!/usr/bin/env bash
# Runs the installer against a fake root with stubbed systemctl/curl.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
one=$(printf 'a%.0s' {1..40}); two=$(printf 'b%.0s' {1..40}); three=$(printf 'c%.0s' {1..40})
r=$t/root; mkdir -p "$t/bin" "$t/in" "$r"
printf '#!/bin/sh\nexit 0\n' > "$t/bin/systemctl"
printf '#!/bin/sh\ngrep -q "$FAIL_SHA" "$AEGIS_ROOT/opt/aegis/current.sha" && exit 1\necho "{\\"ok\\":true}"\n' > "$t/bin/curl"
chmod +x "$t/bin/"*
for sha in $one $two $three; do
  p=$t/pkg-$sha; mkdir -p "$p/runtime" "$p/backend/dist" "$p/frontend-dist" "$p/tools"
  touch "$p/runtime/node" "$p/backend/dist/index.js" "$p/frontend-dist/index.html"
  # Stands for the host setup: records the call and leaves the array service behind.
  printf 'echo "$@" >> "%s/provisioned"; mkdir -p "%s/etc/systemd/system"; touch "%s/etc/systemd/system/nonraid.service"\n' "$t" "$r" "$r" > "$p/tools/install-webui.sh"
  tar -C "$p" -czf "$t/in/aegis-$sha.tar.gz" .
  (cd "$t/in" && sha256sum "aegis-$sha.tar.gz" > "aegis-$sha.tar.gz.sha256")
done
run() { PATH="$t/bin:$PATH" AEGIS_ROOT=$r FAIL_SHA=${FAIL_SHA:-none} AEGIS_HEALTH_TRIES=1 bash "$here/ci/install-release.sh" "$@" >/dev/null 2>&1; }
now() { cat "$r/opt/aegis/current.sha"; }

mkdir -p "$r/projects/aegis-private/host/etc/default"; echo saved > "$r/projects/aegis-private/host/etc/default/nonraid"
run deploy $one "$t/in"
test -f "$r/projects/aegis-private/host/users"
grep -q install_nonraid_driver "$t/provisioned"; grep -q saved "$r/etc/default/nonraid"; [ -L "$r/etc/default/nonraid" ]
echo "ok   empty host is set up and gets its saved files back"
echo keep > "$r/projects/aegis-private/state/data/settings.json"; echo changed > "$r/etc/default/nonraid"
mkdir -p "$r/etc/samba"; echo share > "$r/etc/samba/smb.conf"
run deploy $two "$t/in" v2026.12.000002
[ -L "$r/etc/samba/smb.conf" ]; grep -q share "$r/projects/aegis-private/host/etc/samba/smb.conf"
[ "$(wc -l < "$t/provisioned")" = 1 ]; grep -q changed "$r/projects/aegis-private/host/etc/default/nonraid"
grep -q keep "$r/projects/aegis-private/state/data/settings.json"
tar -tzf "$r/projects/aegis-private/backup/state.tar.gz" | grep -q 'state/data/settings.json'
[ "$(now)" = $two ]; [ "$(cat "$r/opt/aegis/release")" = v2026.12.000002 ]
echo "ok   update keeps the data, backs it up and refreshes the host copy"
if FAIL_SHA=$three run deploy $three "$t/in"; then echo "unhealthy release accepted"; exit 1; fi
[ "$(now)" = $two ]
echo "ok   failed health goes back to the previous version"
run deploy $three "$t/in"; run rollback
[ "$(now)" = $two ]; [ "$(cat "$r/opt/aegis.previous/current.sha")" = $three ]
echo "ok   rollback returns to the previous version and keeps only two"
