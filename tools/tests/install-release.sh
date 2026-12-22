#!/usr/bin/env bash
# Runs the installer against a fake root with stubbed systemctl/curl.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
sha=$(printf 'a%.0s' {1..40})
mkdir -p "$t/bin" "$t/pkg/runtime" "$t/pkg/backend/dist" "$t/pkg/frontend-dist" "$t/in"
printf '#!/bin/sh\nexit 0\n' > "$t/bin/systemctl"
printf '#!/bin/sh\n[ -e "$AEGIS_ROOT/opt/aegis/current.sha" ] && [ -n "$FAIL_NEW" ] && exit 1\necho "{\\"ok\\":true}"\n' > "$t/bin/curl"
chmod +x "$t/bin/"*
touch "$t/pkg/runtime/node" "$t/pkg/backend/dist/index.js" "$t/pkg/frontend-dist/index.html"
tar -C "$t/pkg" -czf "$t/in/aegis-$sha.tar.gz" .
(cd "$t/in" && sha256sum "aegis-$sha.tar.gz" > "aegis-$sha.tar.gz.sha256")
run() { PATH="$t/bin:$PATH" AEGIS_ROOT=$t/root$1 FAIL_NEW=$2 AEGIS_HEALTH_TRIES=1 bash "$here/ci/aegis-install-release.sh" "$sha" "$t/in" >/dev/null 2>&1; }
old() { mkdir -p "$t/root$1/var/lib/nonraid-webui/data"; echo keep > "$t/root$1/var/lib/nonraid-webui/data/settings.json"; }

old ok; run ok ''
grep -q keep "$t/rootok/projects/aegis-private/state/data/settings.json"
test -e "$t/rootok/var/lib/nonraid-webui/data/settings.json" && test -e "$t/rootok/projects/aegis-private/state/.migrated"
echo "ok   first run copies the old state and keeps the original"
echo new > "$t/rootok/projects/aegis-private/state/data/settings.json"; run ok ''
grep -q new "$t/rootok/projects/aegis-private/state/data/settings.json"
echo "ok   later runs never overwrite the state"
old bad; if run bad 1; then echo "unhealthy release accepted"; exit 1; fi
test ! -e "$t/rootbad/opt/aegis" && test ! -e "$t/rootbad/projects/aegis-private/state/.migrated"
echo "ok   failed health rolls back"
