#!/usr/bin/env bash
# Runs as root on staging and production, the same way on both.
#   install-release.sh deploy <sha> <incoming> [release]
#   install-release.sh prepare <sha> <incoming> <release>
#   install-release.sh activate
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
LOCK_DIR=$ROOT/run/lock
# Host files the array and the shares depend on. They live under /projects/aegis-private/host and the
# system path is a link to them. All are written in place, never replaced by rename.
HOST_FILES=(/nonraid.dat /etc/default/nonraid
  /etc/samba/smb.conf /etc/exports /var/lib/samba/private/passdb.tdb)
# Host files only copied there: some are replaced by rename, the others are a host's own additions.
HOST_COPIES=(/etc/nonraid/start-safe-map.tsv /etc/systemd/system/nonraid.service.d/10-iscsi-order.conf
  /etc/systemd/system/nonraid.service.d/20-safe-start.conf /etc/systemd/system/nonraid.service.d/30-service-timeout.conf
  /usr/local/sbin/nonraid-start-safe.sh /usr/local/sbin/nonraid-stop-safe.sh /usr/local/sbin/nonraid-refresh-safe-map.sh
  /usr/local/sbin/iscsi-refresh.sh /usr/local/sbin/recover-storage-network.sh /usr/local/sbin/boot-diagnostics.sh)

port() { sed -n 's/^Environment=HTTP_PORT=//p' "$UNIT" 2>/dev/null || true; }

# Releases older than node-version carry their own Node; they get the same "node" link as the others.
legacy_node() { [ -f "$APP/node-version" ] || [ ! -x "$APP/runtime/node" ] || ln -sfn runtime/node "$APP/node"; }

point_unit() { sed -i "s|^ExecStart=.* /opt/aegis/$2/|ExecStart=/opt/aegis/node /opt/aegis/$2/|" "$1"; }

# Only observes.
healthy() {
  local p
  p=$(port)
  for _ in $(seq 1 "${AEGIS_HEALTH_TRIES:-60}"); do
    curl -fsS -m 3 "http://127.0.0.1:${p:-80}/api/health" 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}

if ! command -v flock >/dev/null 2>&1; then echo "flock is required for release serialization" >&2; exit 1; fi
install -d -m 700 "$LOCK_DIR"
exec 9>"$LOCK_DIR/aegis-release.lock"
flock -n 9 || { echo "another AEGIS release operation is active" >&2; exit 1; }

# The exact runtime of a release is on the host and loads its native module.
loads() {
  [ "$("$2" -v 2>/dev/null)" = "$(cat "$1/node-version")" ] || { echo "the runtime is not Node $(cat "$1/node-version")" >&2; return 1; }
  [ "$("$2" -p process.versions.modules)" = "$(cat "$1/node-abi")" ] || { echo "runtime ABI differs from the package" >&2; return 1; }
  sqlite "$1" "$2"
}
sqlite() {
  [ -d "$1/backend/node_modules/better-sqlite3" ] &&
    "$2" -e 'new (require(process.argv[1]))(":memory:").close()' "$1/backend/node_modules/better-sqlite3" ||
    { echo "native modules do not load" >&2; return 1; }
}

# A run that could not put things back leaves these behind; they are never discarded unread.
refuse_leftovers() {
  if [ -e "$APP.older" ] || [ -e "$APP.swap" ] || { [ ! -e "$APP" ] && [ -e "$APP.previous" ]; }; then
    echo "an earlier run was interrupted; check $APP, $APP.previous, $APP.older and $APP.swap by hand" >&2
    exit 1
  fi
}

# What is there now, so that a failed activation can put it back.
remember() {
  saved=$(mktemp -d)
  moves=()
  [ ! -f "$UNIT" ] || cp -p "$UNIT" "$saved/unit"
  was_active=0
  [ ! -e "$APP" ] || ! systemctl is-active --quiet aegis.service || was_active=1
}

step() { mv "$1" "$2" || return 1; moves+=("$1" "$2"); }

undo_moves() {
  local n
  while [ "${#moves[@]}" -gt 0 ]; do
    n=${#moves[@]}
    mv "${moves[n - 1]}" "${moves[n - 2]}" || return 1
    moves=("${moves[@]:0:n-2}")
  done
}

restore_units() {
  if [ -f "$saved/unit" ]; then
    cp -p "$saved/unit" "$UNIT" || return 1
  elif [ -e "$UNIT" ]; then
    # There was no service before: none is left behind.
    systemctl disable --now --quiet aegis.service || true
    rm -f "$UNIT" || return 1
  fi
}

recover() {
  undo_moves && restore_units && systemctl daemon-reload || return 1
  rm -f "$UNIT.new"
  [ ! -e "$APP" ] || legacy_node || return 1
  if [ "$was_active" = 1 ]; then
    systemctl restart aegis.service && healthy || { echo "ROLLBACK ALSO UNHEALTHY" >&2; return 1; }
  elif [ -f "$saved/unit" ]; then
    systemctl stop aegis.service || return 1
  fi
}

abort() {
  echo "$1" >&2
  if recover; then
    rm -rf "${saved:?}"
    echo "kept what was there before" >&2
  else
    echo "RECOVERY FAILED; nothing was deleted. Check $APP, $APP.previous, $APP.older, $APP.swap, $APP.new and the units in $saved" >&2
  fi
  exit 1
}

start_release() {
  legacy_node && mv "$UNIT.new" "$UNIT" || return 1
  systemctl daemon-reload && systemctl restart aegis.service && healthy
}

remove_public_share() {
  local old_unit="$ROOT/etc/systemd/system/aegis-share-server.service"
  local legacy_unit="$ROOT/etc/systemd/system/nonraid-share-server.service"
  local data
  if [ -f "$old_unit" ]; then systemctl disable --now aegis-share-server.service || return 1; fi
  if [ -f "$legacy_unit" ]; then systemctl disable --now nonraid-share-server.service || return 1; fi
  for account in aegis-share nonraid-share; do
    if getent passwd "$account" >/dev/null 2>&1; then userdel "$account" || return 1; fi
    if getent group "$account" >/dev/null 2>&1; then groupdel "$account" || return 1; fi
  done
  rm -f "$old_unit" "$legacy_unit" "$ROOT/etc/default/aegis-share-server" "$ROOT/etc/default/nonraid-share-server" \
    "$PRIV/host/etc/default/aegis-share-server" "$PRIV/host/etc/default/nonraid-share-server" \
    || return 1
  for data in "$STATE/data" "$ROOT/var/lib/aegis/data"; do
    rm -f "$data/share-links.db" "$data/share-links.db-wal" "$data/share-links.db-shm" "$data/share-token.key" || return 1
  done
  rm -rf "$STATE/share-links" "$ROOT/var/lib/aegis/share-links" || return 1
  systemctl daemon-reload
}

if [ "$ACTION" = rollback ]; then
  refuse_leftovers
  test -d "$APP.previous" || { echo "no previous version to go back to" >&2; exit 1; }
  # Its runtime must already be on the host: going back never downloads.
  prev=$APP.previous
  if [ -f "$prev/node-version" ]; then
    loads "$prev" "$prev/node" || { echo "the previous version cannot run on this host; nothing changed" >&2; exit 1; }
  else
    "$prev/runtime/node" -v >/dev/null 2>&1 && sqlite "$prev" "$prev/runtime/node" ||
      { echo "the previous version cannot run on this host; nothing changed" >&2; exit 1; }
  fi
  remember
  cp -p "$UNIT" "$UNIT.new"
  point_unit "$UNIT.new" backend
  if [ -n "${AEGIS_HTTP_PORT:-}" ]; then
    sed -i "/^Environment=HTTP_PORT=/d; s|^ExecStart=|Environment=HTTP_PORT=$AEGIS_HTTP_PORT\n&|" "$UNIT.new"
  fi
  systemctl stop aegis.service || abort "the service did not stop"
  step "$APP" "$APP.swap" && step "$APP.previous" "$APP" && step "$APP.swap" "$APP.previous" || abort "the versions could not be swapped"
  start_release || abort "the previous version is unhealthy"
  remove_public_share || abort "the public share service could not be removed"
  rm -rf "${saved:?}"
  echo "rolled back to sha=$(cat "$APP/current.sha")"
  exit 0
fi

if [ "$ACTION" = prepare ]; then
  SHA=${2:?commit SHA required}; IN=${3:?incoming directory required}; RELEASE=${4:?release tag required}
  [[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
  [[ $RELEASE =~ ^v[0-9]{4}\.[0-9]{2}\.[0-9]{6}$ ]] || { echo "invalid release tag" >&2; exit 1; }
  NAME=aegis-$SHA
  refuse_leftovers
  test -d "$APP" && test -f "$UNIT" || { echo "an installed AEGIS release is required" >&2; exit 1; }
  [ ! -e "$APP.new" ] || { echo "an AEGIS update is already prepared" >&2; exit 1; }
  trap 'rm -rf "$APP.new"' ERR
  (cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
  mkdir -p "$APP.new"
  tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$APP.new"
  for p in node-version node-abi backend/dist/index.js frontend-dist/index.html tools/node-runtime.sh tools/ci/install-release.sh; do
    test -e "$APP.new/$p" || { rm -rf "$APP.new"; echo "incomplete package: $p" >&2; exit 1; }
  done
  node=$(bash "$APP.new/tools/node-runtime.sh" "$(cat "$APP.new/node-version")") || { rm -rf "$APP.new"; echo "runtime not available; nothing changed" >&2; exit 1; }
  loads "$APP.new" "$node" || { rm -rf "$APP.new"; echo "nothing changed" >&2; exit 1; }
  ln -s "$node" "$APP.new/node"
  echo "$SHA" > "$APP.new/current.sha"
  echo "$RELEASE" > "$APP.new/release"
  systemctl is-active --quiet aegis.service || { rm -rf "$APP.new"; echo "AEGIS service is not active; refusing update" >&2; exit 1; }
  trap - ERR
  echo "prepared sha=$SHA $RELEASE"
  exit 0
fi

if [ "$ACTION" = activate ]; then
  refuse_leftovers
  test -d "$APP.new" && test -f "$APP.new/current.sha" && test -f "$APP.new/release" || {
    echo "no prepared AEGIS release is ready" >&2
    exit 1
  }
  SHA=$(cat "$APP.new/current.sha")
  RELEASE=$(cat "$APP.new/release")
  [[ $SHA =~ ^[0-9a-f]{40}$ ]] && [[ $RELEASE =~ ^v[0-9]{4}\.[0-9]{2}\.[0-9]{6}$ ]] || {
    echo "prepared release markers are invalid" >&2
    exit 1
  }
  remember
  [ "$was_active" = 1 ] || { rm -rf "$APP.new" "${saved:?}"; echo "AEGIS service is not active; refusing update" >&2; exit 1; }
  [ ! -e "$APP.previous" ] || step "$APP.previous" "$APP.older" || abort "the older release could not be set aside"
  step "$APP" "$APP.previous" && step "$APP.new" "$APP" || abort "the release directories could not be swapped"
  systemctl restart aegis.service && healthy || abort "health failed; going back to the previous release"
  rm -rf "${saved:?}" "$APP.older"
  echo "healthy sha=$SHA $RELEASE"
  exit 0
fi

[ "$ACTION" = deploy ] || { echo "unknown action: $ACTION" >&2; exit 1; }
SHA=${2:?commit SHA required}; IN=${3:?incoming directory required}; RELEASE=${4:-}
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
NAME=aegis-$SHA
refuse_leftovers

{ command -v curl && command -v xz; } >/dev/null || { apt-get update -q && apt-get install -y -q curl xz-utils; }
(cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
rm -rf "$APP.new"; mkdir -p "$APP.new"
tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$APP.new"
for p in node-version node-abi backend/dist/index.js frontend-dist/index.html tools/install-webui.sh tools/node-runtime.sh; do
  test -e "$APP.new/$p" || { echo "incomplete package: $p" >&2; exit 1; }
done
# Preflight: the exact runtime of this package is ready and loads it, before anything is changed.
node=$(bash "$APP.new/tools/node-runtime.sh" "$(cat "$APP.new/node-version")") || { echo "runtime not available; nothing changed" >&2; exit 1; }
loads "$APP.new" "$node" || { echo "nothing changed" >&2; exit 1; }
ln -s "$node" "$APP.new/node"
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
  for s in ensure_array_data_account install_system_packages pin_kernel_minor \
    install_smb_conf configure_nfs_threads ensure_mergerfs \
    install_nonraid_driver install_nmdctl_and_units; do steps+=(--step "$s"); done
  bash "$APP.new/tools/install-webui.sh" "${steps[@]}"
fi

# AEGIS cannot create or update shares without its host Samba config. Existing hosts normally
# already have it linked into private storage; repair a genuinely missing path before activation.
ensure_smb_conf() {
  local system_conf="$ROOT/etc/samba/smb.conf"
  local private_conf="$PRIV/host/etc/samba/smb.conf"

  if [ -L "$system_conf" ]; then
    [ -f "$system_conf" ] || { echo "broken Samba config link: $system_conf" >&2; return 1; }
    return 0
  fi
  [ -f "$system_conf" ] && return 0
  [ ! -e "$system_conf" ] || { echo "Samba config is not a regular file: $system_conf" >&2; return 1; }

  if [ -e "$private_conf" ] || [ -L "$private_conf" ]; then
    [ -f "$private_conf" ] && [ ! -L "$private_conf" ] || {
      echo "persisted Samba config is not a regular file: $private_conf" >&2
      return 1
    }
    mkdir -p "$(dirname "$system_conf")"
    ln -s "$private_conf" "$system_conf"
    return 0
  fi

  mkdir -p "$(dirname "$system_conf")"
  bash "$APP.new/tools/install-webui.sh" --step install_smb_conf
  [ -f "$system_conf" ] && [ ! -L "$system_conf" ] || {
    echo "installer did not create Samba config: $system_conf" >&2
    return 1
  }
}

# Reconcile a runtime prerequisite on existing hosts too; the full installer above is first-install-only.
bash "$APP.new/tools/install-webui.sh" --step ensure_acl_tools
bash "$APP.new/tools/install-webui.sh" --step ensure_samba_services
bash "$APP.new/tools/install-webui.sh" --step ensure_nfs_services

ensure_smb_conf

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

# Keep fresh copies of the remaining host files and regular system accounts on every change.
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

remember
# An update keeps the port it had unless one is given.
http_port=${AEGIS_HTTP_PORT:-$(port)}
array=Wants
[ -e "$ROOT/etc/systemd/system/nonraid.service" ] && array=Requires
http=
[ -z "$http_port" ] || http="Environment=HTTP_PORT=$http_port"
cat > "$UNIT.new" <<UNITFILE
[Unit]
Description=AEGIS backend (API server, also serves the built frontend)
After=network.target nonraid.service
$array=nonraid.service

[Service]
Type=simple
WorkingDirectory=/projects/aegis-private/state
Environment=SERVE_FRONTEND=true
Environment=FRONTEND_DIST_PATH=/opt/aegis/frontend-dist
$http
ExecStart=/opt/aegis/node /opt/aegis/backend/dist/index.js
Restart=on-failure
RestartSec=5
# Share mounts are child processes and must survive a restart of the web service.
KillMode=process

[Install]
WantedBy=multi-user.target
UNITFILE

if [ -e "$APP" ]; then
  systemctl stop aegis.service || abort "the service did not stop"
  # The release before the running one is only dropped once the new one is proven.
  [ ! -e "$APP.previous" ] || step "$APP.previous" "$APP.older" || abort "the older version could not be set aside"
  step "$APP" "$APP.previous" || abort "the running version could not be set aside"
fi
step "$APP.new" "$APP" || abort "the new version could not be put in place"
start_release || abort "health failed, going back to the previous version"
systemctl enable --quiet aegis.service && systemctl enable --quiet --now aegis-host-copy.path ||
  abort "the service could not be enabled"
remove_public_share || abort "the public share service could not be removed"
rm -rf "${saved:?}"
rm -rf "$APP.older" || echo "remove $APP.older by hand before the next update" >&2
echo "healthy sha=$SHA ${RELEASE}"
