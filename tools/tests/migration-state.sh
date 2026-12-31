#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/var/lib/nonraid-webui/data" "$root/etc/default"
printf 'important state\n' > "$root/var/lib/nonraid-webui/data/settings.json"
printf 'SHARE_UNLOCK_SECRET=fixture-only\n' > "$root/etc/default/nonraid-share-server"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
cmp "$root/var/lib/nonraid-webui/data/settings.json" "$root/var/lib/aegis/data/settings.json"
test ! -e "$root/etc/default/aegis-share-server"
test -f "$root/etc/default/nonraid-share-server"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
rm "$root/var/lib/aegis/.aegis-migrated"
test -f "$root/var/lib/nonraid-webui/data/settings.json"
# Once marked, the new state may evolve independently of the frozen legacy copy.
printf changed > "$root/var/lib/aegis/data/settings.json"
touch "$root/var/lib/aegis/.aegis-migrated"
AEGIS_MIGRATION_ROOT="$root" bash "$here/ci/migrate-legacy-state.sh"
grep -q changed "$root/var/lib/aegis/data/settings.json"
echo 'PASS: migration copy, repeat, conflict and source retention'
