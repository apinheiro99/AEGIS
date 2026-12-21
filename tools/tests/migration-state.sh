#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/var/lib/nonraid-webui/data" "$root/etc/default"
printf 'important state\n' > "$root/var/lib/nonraid-webui/data/settings.json"
printf 'SHARE_UNLOCK_SECRET=fixture-only\n' > "$root/etc/default/nonraid-share-server"
printf 'CLOUDFLARED_TUNNEL_TOKEN=fixture-only\n' > "$root/etc/default/nonraid-cloudflared"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
cmp "$root/var/lib/nonraid-webui/data/settings.json" "$root/var/lib/aegis/data/settings.json"
cmp "$root/etc/default/nonraid-share-server" "$root/etc/default/aegis-share-server"
cmp "$root/etc/default/nonraid-cloudflared" "$root/etc/default/aegis-cloudflared"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
rm "$root/var/lib/aegis/.aegis-migrated"
printf 'conflict\n' > "$root/etc/default/aegis-share-server"
if AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh" >/dev/null 2>&1; then
  echo 'conflict not detected' >&2; exit 1
fi
test -f "$root/var/lib/nonraid-webui/data/settings.json"
# Once marked, the new state may evolve independently of the frozen legacy copy.
printf changed > "$root/var/lib/aegis/data/settings.json"
touch "$root/var/lib/aegis/.aegis-migrated"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
grep -q changed "$root/var/lib/aegis/data/settings.json"
echo 'PASS: migration copy, repeat, conflict and source retention'
