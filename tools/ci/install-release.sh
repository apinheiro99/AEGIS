#!/usr/bin/env bash
# Runs as root on staging and production, the same way on both.
#   install-release.sh deploy <sha> <incoming> [release]
#   install-release.sh rollback
# Persistent data lives only in /projects/aegis-private; the application lives in /opt/aegis, with the
# version it replaced in /opt/aegis.previous. A host without the array service is set up first.
# It never touches disks or a running array.
set -euo pipefail
ACTION=${1:?deploy or rollback}
ROOT=${AEGIS_ROOT:-}
PRIV=$ROOT/projects/aegis-private
STATE=$PRIV/state
APP=$ROOT/opt/aegis
UNIT=$ROOT/etc/systemd/system/aegis.service
# Host files the array and the shares depend on. They live under /projects/aegis-private/host and the
# system path is a link to them. All are written in place, never replaced by rename.
HOST_FILES=(/nonraid.dat /etc/default/nonraid /etc/default/rclone-rcd /etc/default/aegis-share-server
  /etc/default/aegis-cloudflared /etc/samba/smb.conf /etc/exports /var/lib/samba/private/passdb.tdb)
# Host files only copied there: some are replaced by rename, the others are a host's own additions.
HOST_COPIES=(/etc/nonraid/start-safe-map.tsv /etc/systemd/system/nonraid.service.d/10-iscsi-order.conf
  /etc/systemd/system/nonraid.service.d/20-safe-start.conf /etc/systemd/system/nonraid.service.d/30-service-timeout.conf
  /usr/local/sbin/nonraid-start-safe.sh /usr/local/sbin/nonraid-stop-safe.sh /usr/local/sbin/nonraid-refresh-safe-map.sh
  /usr/local/sbin/iscsi-refresh.sh /usr/local/sbin/recover-storage-network.sh /usr/local/sbin/boot-diagnostics.sh)

port() { sed -n 's/^Environment=HTTP_PORT=//p' "$UNIT" 2>/dev/null || true; }

healthy() {
  systemctl daemon-reload && systemctl restart aegis.service || return 1
  local p
  p=$(port)
  for _ in $(seq 1 "${AEGIS_HEALTH_TRIES:-60}"); do
    curl -fsS -m 3 "http://127.0.0.1:${p:-80}/api/health" 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}

swap() {
  rm -rf "$APP.swap"
  mv "$APP" "$APP.swap"
  mv "$APP.previous" "$APP"
  mv "$APP.swap" "$APP.previous"
}

if [ "$ACTION" = rollback ]; then
  test -d "$APP.previous" || { echo "no previous version to go back to" >&2; exit 1; }
  swap
  if healthy; then echo "rolled back to sha=$(cat "$APP/current.sha")"; exit 0; fi
  swap
  healthy || echo "ROLLBACK ALSO UNHEALTHY" >&2
  echo "the previous version is unhealthy; kept the current one" >&2
  exit 1
fi

[ "$ACTION" = deploy ] || { echo "unknown action: $ACTION" >&2; exit 1; }
SHA=${2:?commit SHA required}; IN=${3:?incoming directory required}; RELEASE=${4:-}
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
NAME=aegis-$SHA

command -v curl >/dev/null || { apt-get update -q && apt-get install -y -q curl; }
(cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
rm -rf "$APP.new"; mkdir -p "$APP.new"
tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$APP.new"
for p in runtime/node backend/dist/index.js frontend-dist/index.html tools/install-webui.sh; do
  test -e "$APP.new/$p" || { echo "incomplete package: $p" >&2; exit 1; }
done
echo "$SHA" > "$APP.new/current.sha"
[ -z "$RELEASE" ] || echo "$RELEASE" > "$APP.new/release"

install -d -m 700 "$PRIV" "$STATE" "$STATE/data"
mkdir -p "$(dirname "$UNIT")"
# Older staging hosts kept the admin account one level up.
if [ -e "$STATE/auth.json" ] && [ ! -e "$STATE/data/auth.json" ]; then mv "$STATE/auth.json" "$STATE/data/auth.json"; fi

# Empty host: put the saved host files back, then install what the application needs.
if [ ! -e "$ROOT/etc/systemd/system/nonraid.service" ]; then
  for f in "${HOST_FILES[@]}" "${HOST_COPIES[@]}"; do
    [ -e "$PRIV/host$f" ] && [ ! -e "$ROOT$f" ] || continue
    mkdir -p "$(dirname "$ROOT$f")"
    case " ${HOST_FILES[*]} " in
      *" $f "*) ln -sfn "$PRIV/host$f" "$ROOT$f" ;;
      *) cp -a "$PRIV/host$f" "$ROOT$f" ;;
    esac
  done
  # Share users and groups come back with the same ids, so file ownership still matches.
  if [ -s "$PRIV/host/groups" ]; then
    while IFS=: read -r name _ gid _; do getent group "$name" >/dev/null || groupadd -g "$gid" "$name"; done < "$PRIV/host/groups"
  fi
  if [ -s "$PRIV/host/users" ]; then
    while IFS=: read -r name _ uid gid _ _ shell; do
      id "$name" >/dev/null 2>&1 || useradd -M -u "$uid" -g "$gid" -s "$shell" "$name"
    done < "$PRIV/host/users"
  fi
  steps=()
  for s in ensure_array_data_account ensure_share_server_account install_system_packages pin_kernel_minor \
    install_smb_conf configure_nfs_threads ensure_mergerfs ensure_tailscale ensure_cloudflared ensure_rclone \
    ensure_node install_nonraid_driver install_nmdctl_and_units provision_share_server_state \
    install_rclone_systemd_unit install_share_server_systemd_unit install_cloudflared_tunnel_systemd_unit \
    install_docker_lxc_array_ordering; do steps+=(--step "$s"); done
  bash "$APP.new/tools/install-webui.sh" "${steps[@]}"
  mkdir -p "$ROOT/usr/local/bin"; ln -sfn /opt/aegis/cli/dist/index.js "$ROOT/usr/local/bin/aegisctl"
fi

# Move each host file under /projects and leave a link in its place. A file that was replaced since
# the last install is taken in again.
for f in "${HOST_FILES[@]}"; do
  [ -f "$ROOT$f" ] && [ ! -L "$ROOT$f" ] || continue
  mkdir -p "$(dirname "$PRIV/host$f")"
  cp -a "$ROOT$f" "$PRIV/host$f"
  cmp -s "$ROOT$f" "$PRIV/host$f"
  ln -sfn "$PRIV/host$f" "$ROOT$f.aegis-link"
  mv -Tf "$ROOT$f.aegis-link" "$ROOT$f"
done

# Keep fresh copies of the rest, and the share users, now and on every later change.
{
  echo '#!/bin/sh'
  echo '# Installed by install-release.sh: copies the host files AEGIS depends on into /projects.'
  echo 'umask 077'
  for f in "${HOST_COPIES[@]}"; do
    printf '[ -e %s%s ] && mkdir -p %s/host%s && cp -a %s%s %s/host%s\n' "$ROOT" "$f" "$PRIV" "$(dirname "$f")" "$ROOT" "$f" "$PRIV" "$f"
  done
  for kind in passwd:users group:groups; do
    printf 'mkdir -p %s/host && getent %s | awk -F: '\''$3 >= 1000 && $3 < 60000'\'' > %s/host/%s\n' "$PRIV" "${kind%:*}" "$PRIV" "${kind#*:}"
  done
  echo 'exit 0'
} > "$APP.new/host-copy.sh"
chmod 700 "$APP.new/host-copy.sh"
sh "$APP.new/host-copy.sh"
cat > "$(dirname "$UNIT")/aegis-host-copy.service" <<UNITFILE
[Unit]
Description=Copy AEGIS host files into /projects

[Service]
Type=oneshot
ExecStart=/opt/aegis/host-copy.sh
UNITFILE
{
  printf '[Unit]\nDescription=Watch the AEGIS host files\n\n[Path]\n'
  for f in "${HOST_COPIES[@]}"; do echo "PathChanged=$f"; done
  echo "PathChanged=/etc/passwd"
  printf '\n[Install]\nWantedBy=multi-user.target\n'
} > "$(dirname "$UNIT")/aegis-host-copy.path"

array=Wants
[ -e "$ROOT/etc/systemd/system/nonraid.service" ] && array=Requires
http=
[ -z "${AEGIS_HTTP_PORT:-}" ] || http="Environment=HTTP_PORT=$AEGIS_HTTP_PORT"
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
$http
ExecStart=/opt/aegis/runtime/node /opt/aegis/backend/dist/index.js
Restart=on-failure
RestartSec=5
# Share mounts are child processes and must survive a restart of the web service.
KillMode=process

[Install]
WantedBy=multi-user.target
UNITFILE

# One copy of the data as it was before this version.
if [ -e "$APP" ]; then
  systemctl stop aegis.service || true
  install -d -m 700 "$PRIV/backup"
  mkdir -p "$PRIV/host"
  tar -C "$PRIV" -czf "$PRIV/backup/state.tar.gz.new" state host
  mv "$PRIV/backup/state.tar.gz.new" "$PRIV/backup/state.tar.gz"
  rm -rf "$APP.previous"; mv "$APP" "$APP.previous"
fi
mv "$APP.new" "$APP"

if healthy; then
  systemctl enable --quiet aegis.service
  systemctl enable --quiet --now aegis-host-copy.path
  echo "healthy sha=$SHA ${RELEASE}"
else
  echo "health failed, going back to the previous version" >&2
  if [ -e "$APP.previous" ]; then
    rm -rf "$APP"; mv "$APP.previous" "$APP"
    healthy || echo "ROLLBACK ALSO UNHEALTHY" >&2
  fi
  exit 1
fi
