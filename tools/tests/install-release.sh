#!/usr/bin/env bash
# Runs the installer against a fake root with stubbed systemctl/curl: success swaps, failed health rolls back.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
sha=$(printf 'a%.0s' {1..40})
mkdir -p "$t/bin" "$t/pkg/runtime" "$t/pkg/backend/dist" "$t/pkg/frontend-dist"
printf '#!/bin/sh\nexit 0\n' > "$t/bin/systemctl"
printf '#!/bin/sh\n[ -e "$AEGIS_ROOT/opt/nonraid-webui/current.sha" ] && [ -n "$FAIL_NEW" ] && exit 1\necho "{\\"ok\\":true}"\n' > "$t/bin/curl"
chmod +x "$t/bin/"*
touch "$t/pkg/runtime/node" "$t/pkg/backend/dist/index.js" "$t/pkg/frontend-dist/index.html"
SUDO_USER=$(id -un); export SUDO_USER; HOME_DIR=$(getent passwd "$SUDO_USER" | cut -d: -f6)
run() {
  r=$t/root$1; in=$r$HOME_DIR/aegis-deploy/incoming
  mkdir -p "$in" "$r/opt/nonraid-webui" "$r/var/lib/nonraid-webui"; echo old > "$r/opt/nonraid-webui/marker"
  tar -C "$t/pkg" -czf "$in/aegis-$sha.tar.gz" .
  (cd "$in" && sha256sum "aegis-$sha.tar.gz" > "aegis-$sha.tar.gz.sha256")
  PATH="$t/bin:$PATH" AEGIS_ROOT=$r FAIL_NEW=$2 AEGIS_HEALTH_TRIES=1 bash "$here/ci/aegis-install-release.sh" "$sha" >/dev/null 2>&1
}
run ok '' || { echo "success case failed"; exit 1; }
test -e "$t/rootok/opt/nonraid-webui/current.sha" && test ! -e "$t/rootok/opt/nonraid-webui.previous" && echo "ok   new release installed, previous removed"
if run bad 1; then echo "unhealthy release accepted"; exit 1; fi
test -e "$t/rootbad/opt/nonraid-webui/marker" && test ! -e "$t/rootbad/etc/systemd/system/nonraid-webui.service.d/20-aegis-runtime.conf" && echo "ok   rollback restores previous"
