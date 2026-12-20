#!/usr/bin/env bash
# Installed as /usr/local/sbin/aegis-install-release; the only command the deploy user may sudo.
# Swaps the application directory, restarts the web service and rolls back if health fails.
# It never touches disks, the array or /var/lib (except a one-time backup).
set -euo pipefail
SHA=${1:?commit SHA required}
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
ROOT=${AEGIS_ROOT:-}
IN=$ROOT$(getent passwd "${SUDO_USER:?run through sudo}" | cut -d: -f6)/aegis-deploy/incoming
APP=$ROOT/opt/nonraid-webui
DROPIN=$ROOT/etc/systemd/system/nonraid-webui.service.d/20-aegis-runtime.conf
NAME=aegis-$SHA

(cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
rm -rf "$APP.new"; mkdir -p "$APP.new"
tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$APP.new"
for p in runtime/node backend/dist/index.js frontend-dist/index.html; do
  test -e "$APP.new/$p" || { echo "incomplete package: $p" >&2; exit 1; }
done
echo "$SHA" > "$APP.new/current.sha"

# One-time safety copy of what existed before the first automated deploy.
if [ ! -e "$APP.pre-aegis" ]; then
  cp -a "$APP" "$APP.pre-aegis"
  if [ -d "$ROOT/var/lib/nonraid-webui" ]; then cp -a "$ROOT/var/lib/nonraid-webui" "$ROOT/var/lib/nonraid-webui.pre-aegis"; fi
fi

had_dropin=0; [ -e "$DROPIN" ] && had_dropin=1
rm -rf "$APP.previous"; mv "$APP" "$APP.previous"; mv "$APP.new" "$APP"
mkdir -p "$(dirname "$DROPIN")"
printf '[Service]\nExecStart=\nExecStart=/opt/nonraid-webui/runtime/node /opt/nonraid-webui/backend/dist/index.js\n' > "$DROPIN"

healthy() {
  systemctl daemon-reload && systemctl restart nonraid-webui.service || return 1
  for _ in $(seq 1 "${AEGIS_HEALTH_TRIES:-60}"); do
    curl -fsS -m 3 http://127.0.0.1/api/health 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}

if healthy; then
  rm -rf "$APP.previous"
  echo "production healthy sha=$SHA"
else
  echo "health failed, rolling back" >&2
  rm -rf "$APP"; mv "$APP.previous" "$APP"
  [ "$had_dropin" = 1 ] || rm -f "$DROPIN"
  healthy || echo "ROLLBACK ALSO UNHEALTHY" >&2
  exit 1
fi
