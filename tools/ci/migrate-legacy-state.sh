#!/usr/bin/env bash
# Copy-only migration. Never deletes legacy files or prints credential contents.
set -euo pipefail
ROOT=${AEGIS_MIGRATION_ROOT:-}
if [ -n "$ROOT" ]; then
  [[ "$ROOT" = /* && "$ROOT" != "/" ]] || { echo "invalid migration root" >&2; exit 1; }
else
  [ "$(id -u)" -eq 0 ] || { echo "root required" >&2; exit 1; }
fi
if [ -f "$ROOT/var/lib/aegis/.aegis-migrated" ]; then
  exit 0
fi
for pair in   /var/lib/nonraid-webui:/var/lib/aegis   /etc/default/nonraid-share-server:/etc/default/aegis-share-server   /etc/default/nonraid-cloudflared:/etc/default/aegis-cloudflared; do
  old="$ROOT${pair%%:*}"
  new="$ROOT${pair#*:}"
  [ -e "$old" ] || continue
  if [ -e "$new" ]; then
    if [ -f "$old" ] && [ -f "$new" ]; then
      cmp -s "$old" "$new" || { echo "conflicting migration state: ${pair#*:}" >&2; exit 1; }
    elif [ -d "$old" ] && [ -d "$new" ]; then
      # A re-run must not silently accept divergent persistent state.
      diff -qr "$old" "$new" >/dev/null || { echo "conflicting migration state: ${pair#*:}" >&2; exit 1; }
    else
      echo "conflicting migration types: ${pair#*:}" >&2; exit 1
    fi
  else
    mkdir -p "$(dirname "$new")"
    cp -a -- "$old" "$new"
  fi
done

# The marker is written last, only after all copy/compare steps succeeded.
# Fresh installations with no legacy state need no marker.
if [ -d "$ROOT/var/lib/nonraid-webui" ]; then
  touch "$ROOT/var/lib/aegis/.aegis-migrated"
fi
