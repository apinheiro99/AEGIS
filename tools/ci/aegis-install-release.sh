#!/usr/bin/env bash
# Runs as root on production: installs one release. Persistent data lives only in
# /projects/aegis-private; the application lives in /opt/aegis. It never touches disks or the array.
# A host still running the old nonraid-webui service is moved on the first run: its state is
# copied (never moved or deleted) and the old service is disabled.
set -euo pipefail
SHA=${1:?commit SHA required}; IN=${2:?incoming directory required}
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
ROOT=${AEGIS_ROOT:-}
PRIV=$ROOT/projects/aegis-private
STATE=$PRIV/state
APP=$ROOT/opt/aegis
UNIT=$ROOT/etc/systemd/system/aegis.service
OLD_STATE=$ROOT/var/lib/nonraid-webui
NAME=aegis-$SHA

(cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
rm -rf "$APP.new"; mkdir -p "$APP.new"
tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$APP.new"
for p in runtime/node backend/dist/index.js frontend-dist/index.html; do
  test -e "$APP.new/$p" || { echo "incomplete package: $p" >&2; exit 1; }
done
echo "$SHA" > "$APP.new/current.sha"

mkdir -p "$PRIV"; chmod 700 "$PRIV"; mkdir -p "$STATE" "$(dirname "$UNIT")"
migrating=0
if [ ! -e "$STATE/.migrated" ] && [ -d "$OLD_STATE" ]; then
  migrating=1
  systemctl stop nonraid-webui.service
  cp -a "$OLD_STATE/." "$STATE/" || { systemctl start nonraid-webui.service; exit 1; }
fi

array=Wants
[ -e "$ROOT/etc/systemd/system/nonraid.service" ] || [ -e "$ROOT/usr/lib/systemd/system/nonraid.service" ] && array=Requires
cat > "$UNIT" <<UNITFILE
[Unit]
Description=AEGIS backend (API server, also serves the built frontend)
After=network.target nonraid.service
$array=nonraid.service

[Service]
Type=simple
RuntimeDirectory=aegis
RuntimeDirectoryMode=0750
WorkingDirectory=/projects/aegis-private/state
Environment=SERVE_FRONTEND=true
Environment=FRONTEND_DIST_PATH=/opt/aegis/frontend-dist
ExecStart=/opt/aegis/runtime/node /opt/aegis/backend/dist/index.js
Restart=on-failure
RestartSec=5
# Share mounts are child processes and must survive a restart of the web service.
KillMode=process

[Install]
WantedBy=multi-user.target
UNITFILE

rm -rf "$APP.previous"; if [ -e "$APP" ]; then mv "$APP" "$APP.previous"; fi; mv "$APP.new" "$APP"

healthy() {
  systemctl daemon-reload && systemctl restart aegis.service || return 1
  for _ in $(seq 1 "${AEGIS_HEALTH_TRIES:-60}"); do
    curl -fsS -m 3 http://127.0.0.1/api/health 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}

if healthy; then
  systemctl enable --quiet aegis.service
  if [ "$migrating" = 1 ]; then systemctl disable --quiet nonraid-webui.service; touch "$STATE/.migrated"; fi
  rm -rf "$APP.previous"
  echo "production healthy sha=$SHA"
else
  echo "health failed, rolling back" >&2
  rm -rf "$APP"; if [ -e "$APP.previous" ]; then mv "$APP.previous" "$APP"; fi
  if [ "$migrating" = 1 ]; then
    systemctl stop aegis.service || true; systemctl start nonraid-webui.service
  else
    healthy || echo "ROLLBACK ALSO UNHEALTHY" >&2
  fi
  exit 1
fi
