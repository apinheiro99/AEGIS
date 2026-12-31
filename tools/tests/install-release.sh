#!/usr/bin/env bash
# Runs the installer against a fake root with stubbed systemctl/curl.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
one=$(printf 'a%.0s' {1..40}); two=$(printf 'b%.0s' {1..40}); three=$(printf 'c%.0s' {1..40})
r=$t/root; mkdir -p "$t/bin" "$t/in" "$r"
# systemctl, mv and tar fail on demand: FAIL_<NAME> is a pattern over the arguments, FAIL_ONCE limits it to one time.
inject() { printf 'case "$*" in ${FAIL_%s:-//none}) if [ -z "${FAIL_ONCE:-}" ] || [ ! -e "%s/failed" ]; then : > "%s/failed"; exit 1; fi ;; esac\n' "$1" "$t" "$t"; }
{ echo '#!/bin/bash'; echo "echo \"\$*\" >> \"$t/systemctl\""; inject SYSTEMCTL
  printf 'case "$*" in "restart aegis.service") [ -f "$AEGIS_ROOT/etc/samba/smb.conf" ] || exit 1 ;; esac\n'
  printf 'case "$1 $3" in "is-active aegis.service") [ ! -e "%s/inactive" ] ;; esac\n' "$t"
} > "$t/bin/systemctl"
printf '#!/bin/bash\ncase "$1:$2" in passwd:aegis-share) [ -e "%s/share-user" ] || exit 2; echo "aegis-share:x:1234:1234::/nonexistent:/usr/sbin/nologin"; exit 0 ;; group:aegis-share) [ -e "%s/share-group" ] || exit 2; echo "aegis-share:x:1234:"; exit 0 ;; passwd:nonraid-share|group:nonraid-share) exit 2 ;; esac\nexec /usr/bin/getent "$@"\n' "$t" "$t" > "$t/bin/getent"
printf '#!/bin/bash\necho "userdel $1" >> "%s/identity-actions"\nrm -f "%s/share-user"\n' "$t" "$t" > "$t/bin/userdel"
printf '#!/bin/bash\necho "groupdel $1" >> "%s/identity-actions"\nrm -f "%s/share-group"\n' "$t" "$t" > "$t/bin/groupdel"
for tool in mv tar; do { echo '#!/bin/bash'; inject ${tool^^}; echo "exec $(command -v $tool) \"\$@\""; } > "$t/bin/$tool"; done
# Stands for a Node binary: answers version, ABI and the SQLite load.
for v in "26 v26.15.1 147" "24 v24.11.0 137"; do
  read -r major version abi <<<"$v"
  printf '#!/bin/sh\ncase "$*" in -e*) [ -z "${FAIL_SQLITE:-}" ] ;; *modules*) echo %s ;; *) echo %s ;; esac\n' "$abi" "$version" > "$t/node$major"; chmod +x "$t/node$major"
done
printf '#!/bin/sh\ngrep -q "$FAIL_SHA" "$AEGIS_ROOT/opt/aegis/current.sha" && exit 1\necho "{\\"ok\\":true}"\n' > "$t/bin/curl"
chmod +x "$t/bin/"*
printf '#!/bin/sh\nexit 0\n' > "$t/bin/setfacl"; chmod +x "$t/bin/setfacl"
for sha in $one $two $three; do
  p=$t/pkg-$sha; mkdir -p "$p/backend/dist" "$p/frontend-dist" "$p/tools/ci"
  mkdir -p "$p/tools/config"; cp "$here/config/smb.conf" "$p/tools/config/smb.conf"
  v=v26.15.1; abi=147; [ $sha != $two ] || { v=v24.11.0; abi=137; }; echo $v > "$p/node-version"; echo $abi > "$p/node-abi"; mkdir -p "$p/backend/node_modules/better-sqlite3"; touch "$p/backend/dist/index.js" "$p/frontend-dist/index.html"
  # Stands for the host setup: records the call and leaves the array service behind.
  printf 'echo "$@" >> "%s/provisioned"; for arg in "$@"; do if [ "$arg" = install_smb_conf ]; then mkdir -p "%s/etc/samba"; cp "%s/tools/config/smb.conf" "%s/etc/samba/smb.conf"; fi; if [ "$arg" = ensure_samba_services ] && [ -n "${FAIL_SAMBA_RECONCILE:-}" ]; then exit 1; fi; done; mkdir -p "%s/etc/systemd/system"; touch "%s/etc/systemd/system/nonraid.service"\n' "$t" "$r" "$p" "$r" "$r" "$r" > "$p/tools/install-webui.sh"
  # Stands for node-runtime.sh: "downloads" once, refuses when offline.
  printf '[ -e "%s/nodes/$1" ] || { [ ! -e "%s/offline" ] || exit 1; echo "$1" >> "%s/downloads"; mkdir -p "%s/nodes"; cp "%s/node${1:1:2}" "%s/nodes/$1"; }\necho "%s/nodes/$1"\n' "$t" "$t" "$t" "$t" "$t" "$t" "$t" > "$p/tools/node-runtime.sh"
  touch "$p/tools/ci/install-release.sh"
  tar -C "$p" -czf "$t/in/aegis-$sha.tar.gz" .
  (cd "$t/in" && sha256sum "aegis-$sha.tar.gz" > "aegis-$sha.tar.gz.sha256")
done
run() { PATH="$t/bin:$PATH" AEGIS_ROOT=$r FAIL_SHA=${FAIL_SHA:-none} AEGIS_HEALTH_TRIES=1 bash "$here/ci/install-release.sh" "$@" >"$t/last-run" 2>&1; }
now() { cat "$r/opt/aegis/current.sha"; }

# Exercise the actual installer helper with disposable package/service command state.
log() { :; }
fail() { echo "ERROR: $*" >&2; return 1; }
eval "$(sed -n '/^ensure_samba_services() {/,/^}/p' "$here/install-webui.sh")"
samba_test_reset() {
  rm -rf "$t/samba"; mkdir -p "$t/samba/bin"; : > "$t/samba/calls"
  cat > "$t/samba/bin/dpkg-query" <<'STUB'
#!/bin/bash
if [ -e "$SAMBA_TEST_ROOT/installed" ]; then echo 'install ok installed'; else exit 1; fi
STUB
  cat > "$t/samba/bin/apt-get" <<'STUB'
#!/bin/bash
echo "apt-get $*" >> "$SAMBA_TEST_ROOT/calls"
echo "UCF_FORCE_CONFFOLD=${UCF_FORCE_CONFFOLD:-unset}" >> "$SAMBA_TEST_ROOT/calls"
[ -z "${FAIL_SAMBA_APT:-}" ] || exit 2
if [ "$1" = install ] && [ -e "$SAMBA_TEST_ROOT/smb.conf" ] && [ "${UCF_FORCE_CONFFOLD:-}" != 1 ]; then echo package-default > "$SAMBA_TEST_ROOT/smb.conf"; fi
case " $* " in
  *" --reinstall samba "*) [ -n "${LEAVE_SAMBA_UNIT_MISSING:-}" ] || touch "$SAMBA_TEST_ROOT/smbd-unit"; touch "$SAMBA_TEST_ROOT/nmbd-unit" ;;
  *" install "*) touch "$SAMBA_TEST_ROOT/installed" "$SAMBA_TEST_ROOT/smbd-unit" "$SAMBA_TEST_ROOT/nmbd-unit"; touch "$SAMBA_TEST_ROOT/bin/smbd" "$SAMBA_TEST_ROOT/bin/nmbd"; chmod +x "$SAMBA_TEST_ROOT/bin/smbd" "$SAMBA_TEST_ROOT/bin/nmbd" ;;
esac
STUB
  cat > "$t/samba/bin/systemctl" <<'STUB'
#!/bin/bash
echo "systemctl $*" >> "$SAMBA_TEST_ROOT/calls"
case "$1" in
  daemon-reload) exit 0 ;;
  show)
    unit=${@: -1}; service=${unit%.service}
    [ -e "$SAMBA_TEST_ROOT/$service-unit" ] && echo loaded || echo not-found
    ;;
  enable)
    [ -e "$SAMBA_TEST_ROOT/smbd-unit" ] && [ -e "$SAMBA_TEST_ROOT/nmbd-unit" ] || exit 5
    [ -z "${FAIL_SAMBA_SERVICE:-}" ] || exit 6
    touch "$SAMBA_TEST_ROOT/smbd-active" "$SAMBA_TEST_ROOT/nmbd-active"
    ;;
  is-active)
    service=${@: -1}; service=${service%.service}
    [ -e "$SAMBA_TEST_ROOT/$service-active" ]
    ;;
  restart|start) exit 6 ;;
  *) exit 7 ;;
esac
STUB
  chmod +x "$t/samba/bin/"*
}
run_samba_helper() { PATH="$t/samba/bin:$PATH" SAMBA_TEST_ROOT="$t/samba" ensure_samba_services; }
samba_test_reset
touch "$t/samba/installed" "$t/samba/smbd-unit" "$t/samba/nmbd-unit" "$t/samba/smbd-active" "$t/samba/nmbd-active"
touch "$t/samba/bin/smbd" "$t/samba/bin/nmbd"; chmod +x "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
run_samba_helper
! grep -q '^apt-get ' "$t/samba/calls"; ! grep -q '^systemctl restart ' "$t/samba/calls"
echo "ok   existing Samba prerequisites do not reinstall or restart services"
samba_test_reset
echo preserved-smb-config > "$t/samba/smb.conf"
run_samba_helper
grep -q '^apt-get update' "$t/samba/calls"; grep -q '^apt-get install -y --no-install-recommends samba$' "$t/samba/calls"
grep -q '^UCF_FORCE_CONFFOLD=1$' "$t/samba/calls"; [ "$(cat "$t/samba/smb.conf")" = preserved-smb-config ]
grep -q '^systemctl enable --now smbd nmbd$' "$t/samba/calls"
echo "ok   missing Samba package is installed and services become active"
samba_test_reset
echo preserved-smb-config > "$t/samba/smb.conf"
touch "$t/samba/installed" "$t/samba/nmbd-unit" "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
chmod +x "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
run_samba_helper
grep -q '^apt-get install -y --no-install-recommends --reinstall samba$' "$t/samba/calls"
grep -q '^UCF_FORCE_CONFFOLD=1$' "$t/samba/calls"; [ "$(cat "$t/samba/smb.conf")" = preserved-smb-config ]
grep -q '^systemctl daemon-reload$' "$t/samba/calls"
echo "ok   missing package-owned Samba unit triggers reinstall and daemon reload"
samba_test_reset
if (FAIL_SAMBA_APT=1 run_samba_helper) >/dev/null 2>&1; then echo "Samba package repair failure accepted"; exit 1; fi
echo "ok   failed Samba package repair is rejected"
samba_test_reset
touch "$t/samba/installed" "$t/samba/nmbd-unit" "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
chmod +x "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
if (LEAVE_SAMBA_UNIT_MISSING=1 run_samba_helper) >/dev/null 2>&1; then echo "missing Samba unit after repair accepted"; exit 1; fi
echo "ok   incomplete Samba package repair fails closed"
samba_test_reset
touch "$t/samba/installed" "$t/samba/smbd-unit" "$t/samba/nmbd-unit" "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
chmod +x "$t/samba/bin/smbd" "$t/samba/bin/nmbd"
if (FAIL_SAMBA_SERVICE=1 run_samba_helper) >/dev/null 2>&1; then echo "inactive Samba service accepted"; exit 1; fi
echo "ok   Samba service activation failure is rejected"

mkdir -p "$r/projects/aegis-private/host/etc/default"; echo saved > "$r/projects/aegis-private/host/etc/default/nonraid"
run deploy $one "$t/in"
test -f "$r/projects/aegis-private/host/users"
grep -q install_nonraid_driver "$t/provisioned"; grep -q saved "$r/etc/default/nonraid"; [ -L "$r/etc/default/nonraid" ]
grep -q "^ExecStart=/opt/aegis/node /opt/aegis/backend/" "$r/etc/systemd/system/aegis.service"
[ "$(readlink "$r/opt/aegis/node")" = "$t/nodes/v26.15.1" ]; [ "$(wc -l < "$t/downloads")" = 1 ]
! grep -q ensure_node "$t/provisioned" || exit 1
echo "ok   empty host is set up and gets its saved files back"
saved_smb_conf=$r/projects/aegis-private/host/etc/samba/smb.conf
cmp "$here/config/smb.conf" "$saved_smb_conf"
rm "$r/etc/samba/smb.conf"
run deploy $one "$t/in"
[ -L "$r/etc/samba/smb.conf" ] && [ "$(readlink "$r/etc/samba/smb.conf")" = "$saved_smb_conf" ]
cmp "$here/config/smb.conf" "$r/etc/samba/smb.conf"
echo "ok   existing host restores its saved smb.conf before release activation"
rm "$r/etc/samba/smb.conf" "$saved_smb_conf"
provisioned_before=$(wc -l < "$t/provisioned")
run deploy $one "$t/in"
[ -L "$r/etc/samba/smb.conf" ]
cmp "$here/config/smb.conf" "$r/etc/samba/smb.conf"
tail -n +$((provisioned_before + 1)) "$t/provisioned" > "$t/provisioned-order"
reconcile_line=$(grep -n -- '--step ensure_samba_services' "$t/provisioned-order" | cut -d: -f1)
config_line=$(grep -n -- '--step install_smb_conf' "$t/provisioned-order" | cut -d: -f1)
[ "$reconcile_line" -lt "$config_line" ]
echo "ok   existing host creates the canonical smb.conf when both copies are absent"
rm "$r/etc/samba/smb.conf"
ln -s "$t/missing-smb.conf" "$r/etc/samba/smb.conf"
: > "$t/systemctl"; cp "$r/etc/systemd/system/aegis.service" "$t/unit-before-smb"
if run deploy $one "$t/in"; then echo "dangling smb.conf link accepted"; exit 1; fi
[ -L "$r/etc/samba/smb.conf" ] && [ ! -e "$r/etc/samba/smb.conf" ]
cmp "$t/unit-before-smb" "$r/etc/systemd/system/aegis.service"; ! grep -q '^stop aegis.service$' "$t/systemctl"
rm "$r/etc/samba/smb.conf"
echo "ok   existing host fails closed on a dangling smb.conf link"
rm "$saved_smb_conf"
ln -s "$t/missing-private-smb.conf" "$saved_smb_conf"
: > "$t/systemctl"; cp "$r/etc/systemd/system/aegis.service" "$t/unit-before-smb"
if run deploy $one "$t/in"; then echo "dangling persisted smb.conf link accepted"; exit 1; fi
[ -L "$saved_smb_conf" ] && [ ! -e "$saved_smb_conf" ]
cmp "$t/unit-before-smb" "$r/etc/systemd/system/aegis.service"; ! grep -q '^stop aegis.service$' "$t/systemctl"
rm "$saved_smb_conf"
run deploy $one "$t/in"
echo "ok   existing host fails closed on a dangling persisted smb.conf link"
before_reconcile_failure=$(now); : > "$t/systemctl"
if (FAIL_SAMBA_RECONCILE=1 run deploy $one "$t/in"); then echo "release continued after Samba reconciliation failure"; exit 1; fi
[ "$(now)" = "$before_reconcile_failure" ]
! grep -q '^stop aegis.service$' "$t/systemctl"
grep -q -- '--step ensure_samba_services' "$t/provisioned"
grep -q -- '--step ensure_nfs_services' "$t/provisioned"
echo "ok   Samba prerequisite failure stops deployment before AEGIS activation"
echo keep > "$r/projects/aegis-private/state/data/settings.json"; echo changed > "$r/etc/default/nonraid"
mkdir -p "$r/etc/samba" "$r/etc/default" "$r/etc/systemd/system" "$r/var/lib/aegis/data" "$r/projects/aegis-private/state/data" "$r/projects/aegis-private/state/share-links" "$r/var/lib/aegis/share-links" "$r/var/lib/samba/private" "$r/srv/share"
printf '[global] native samba config\n' > "$t/expected-smb.conf"
cp "$t/expected-smb.conf" "$r/etc/samba/smb.conf"
echo '/srv/share *(rw,sync)' > "$r/etc/exports"
echo 'passdb fixture' > "$r/var/lib/samba/private/passdb.tdb"
echo 'file fixture' > "$r/srv/share/keep.txt"; chmod 640 "$r/srv/share/keep.txt"
printf '[Service]\nExecStart=/opt/aegis/share-server/dist/index.js\n' > "$r/etc/systemd/system/aegis-share-server.service"
printf '[Service]\nExecStart=/opt/nonraid/share-server/index.js\n' > "$r/etc/systemd/system/nonraid-share-server.service"
printf 'SHARE_UNLOCK_SECRET=fixture\n' > "$r/etc/default/aegis-share-server"
printf 'SHARE_UNLOCK_SECRET=legacy\n' > "$r/etc/default/nonraid-share-server"
touch "$r/var/lib/aegis/data/share-links.db" "$r/var/lib/aegis/data/share-token.key" "$r/projects/aegis-private/state/data/share-links.db" "$r/projects/aegis-private/state/data/share-links.db-wal" "$r/projects/aegis-private/state/data/share-links.db-shm" "$r/projects/aegis-private/state/data/share-token.key" "$t/share-user" "$t/share-group"
run deploy $two "$t/in" v2026.12.000002
[ -L "$r/etc/samba/smb.conf" ]; cmp "$t/expected-smb.conf" "$r/projects/aegis-private/host/etc/samba/smb.conf"
[ ! -e "$r/etc/systemd/system/aegis-share-server.service" ] && [ ! -e "$r/etc/systemd/system/nonraid-share-server.service" ]
[ ! -e "$r/etc/default/aegis-share-server" ] && [ ! -e "$r/etc/default/nonraid-share-server" ]
[ ! -e "$r/projects/aegis-private/host/etc/default/aegis-share-server" ] && [ ! -e "$r/projects/aegis-private/host/etc/default/nonraid-share-server" ]
[ ! -e "$r/var/lib/aegis/data/share-links.db" ] && [ ! -e "$r/var/lib/aegis/data/share-token.key" ] && [ ! -e "$r/var/lib/aegis/share-links" ]
[ ! -e "$r/projects/aegis-private/state/data/share-links.db" ] && [ ! -e "$r/projects/aegis-private/state/data/share-token.key" ] && [ ! -e "$r/projects/aegis-private/state/share-links" ]
[ ! -e "$t/share-user" ] && [ ! -e "$t/share-group" ]
[ ! -e "$r/projects/aegis-private/host/etc/default/aegis-share-server" ] && [ ! -e "$r/projects/aegis-private/host/etc/default/nonraid-share-server" ]
[ "$(cat "$r/srv/share/keep.txt")" = 'file fixture' ] && [ "$(stat -c %a "$r/srv/share/keep.txt")" = 640 ]
[ "$(cat "$r/etc/exports")" = '/srv/share *(rw,sync)' ]
grep -q '^userdel aegis-share$' "$t/identity-actions"; grep -q '^groupdel aegis-share$' "$t/identity-actions"
grep -q '^disable --now aegis-share-server.service$' "$t/systemctl"
  [ "$(wc -l < "$t/provisioned")" = 26 ]; grep -q changed "$r/projects/aegis-private/host/etc/default/nonraid"
grep -q keep "$r/projects/aegis-private/state/data/settings.json"
[ ! -e "$r/projects/aegis-private/backup/state.tar.gz" ]
[ "$(now)" = $two ]; [ "$(cat "$r/opt/aegis/release")" = v2026.12.000002 ]
echo "ok   update keeps the data without creating a state snapshot"
mkdir -p "$r/projects/aegis-private/backup"
printf 'legacy state archive must be preserved\n' > "$r/projects/aegis-private/backup/state.tar.gz"
cp "$r/projects/aegis-private/backup/state.tar.gz" "$t/legacy-state.tar.gz"
run deploy $three "$t/in"
cmp "$t/legacy-state.tar.gz" "$r/projects/aegis-private/backup/state.tar.gz"
run rollback
[ "$(now)" = $two ]; [ "$(cat "$r/opt/aegis.previous/current.sha")" = $three ]
cmp "$t/legacy-state.tar.gz" "$r/projects/aegis-private/backup/state.tar.gz"
echo "ok   update and rollback preserve the legacy state archive"
rm "$r/projects/aegis-private/backup/state.tar.gz"
if FAIL_SHA=$three run deploy $three "$t/in"; then echo "unhealthy release accepted"; exit 1; fi
[ "$(now)" = $two ]; [ ! -e "$r/projects/aegis-private/backup/state.tar.gz" ]
echo "ok   failed update rolls back with no state snapshot"
run deploy $three "$t/in"; run rollback
[ "$(now)" = $two ]; [ "$(cat "$r/opt/aegis.previous/current.sha")" = $three ]
echo "ok   manual rollback returns to the previous release without a snapshot"
touch "$t/offline"; run rollback; [ "$(now)" = $three ]; run rollback; [ "$(now)" = $two ]
[ "$(readlink "$r/opt/aegis/node")" = "$t/nodes/v24.11.0" ]
echo "ok   rollback between releases with different ABI works offline"
# A failed preflight changes nothing and stops nothing.
rm "$t/nodes/v26.15.1"; cp "$r/etc/systemd/system/aegis.service" "$t/unit"; : > "$t/systemctl"
if run deploy $one "$t/in"; then echo "deploy without runtime accepted"; exit 1; fi
cmp "$t/unit" "$r/etc/systemd/system/aegis.service"; [ "$(now)" = $two ]; ! grep -q stop "$t/systemctl" || exit 1
[ "$(readlink "$r/opt/aegis/node")" = "$t/nodes/v24.11.0" ]
echo "ok   failed preflight leaves unit, runtime and service alone"
rm "$t/offline"
# A release from before this contract carries its own Node.
prev=$r/opt/aegis.previous; rm "$prev/node" "$prev/node-version" "$prev/node-abi"; mkdir -p "$prev/runtime"; cp "$t/node24" "$prev/runtime/node"
printf '[Service]\nExecStart=/opt/aegis/runtime/node /opt/aegis/backend/dist/index.js\n' > "$t/legacy"
touch "$t/offline"; run rollback
[ "$(readlink "$r/opt/aegis/node")" = runtime/node ]; [ -x "$r/opt/aegis/node" ]
echo "ok   rollback to a release with its own Node works offline"
cp "$t/legacy" "$r/etc/systemd/system/aegis.service"; rm "$r/opt/aegis/node" "$t/offline"
if FAIL_SHA=$three run deploy $three "$t/in"; then echo "unhealthy release accepted"; exit 1; fi
cmp "$t/legacy" "$r/etc/systemd/system/aegis.service"
echo "ok   failed health restores the old unit"

# Failure injection. Starting point: $two active and running, $three previous, port 8080.
rm -rf "$r" "$t/failed"; mkdir -p "$r"
export AEGIS_HTTP_PORT=8080; run deploy $three "$t/in"; unset AEGIS_HTTP_PORT
run deploy $two "$t/in"
unit=$r/etc/systemd/system/aegis.service; share=$r/etc/systemd/system/aegis-share-server.service
grep -qx Environment=HTTP_PORT=8080 "$unit"
echo "ok   update without override keeps the port"
printf '[Service]\nExecStart=/usr/bin/node /opt/aegis/share-server/dist/index.js\n' > "$share"
cp "$unit" "$t/unit"; cp "$share" "$t/share"
intact() {
  [ "$(now)" = $two ] && [ "$(cat "$r/opt/aegis.previous/current.sha")" = $three ] && cmp "$t/unit" "$unit" && cmp "$t/share" "$share" &&
    [ "$(readlink "$r/opt/aegis/node")" = "$t/nodes/v24.11.0" ] && [ ! -e "$r/opt/aegis.older" ] && [ ! -e "$r/opt/aegis.swap" ]
}
# The service was left alone, or started again after it was stopped.
running_again() { ! grep -q '^stop aegis' "$t/systemctl" || tail -n 4 "$t/systemctl" | grep -q '^restart aegis'; }
fails() {
  local name=$1; shift; : > "$t/systemctl"; rm -f "$t/failed"
  if (for assignment in "$@"; do key=${assignment%%=*}; value=${assignment#*=}; [[ $key =~ ^[A-Z_][A-Z0-9_]*$ ]] || exit 1; printf -v "$key" '%s' "$value"; export "$key"; done
    PATH="$t/bin:$PATH" AEGIS_ROOT=$r AEGIS_HEALTH_TRIES=1 FAIL_SHA=${FAIL_SHA:-none} bash "$here/ci/install-release.sh" $action >"$t/out" 2>&1); then echo "FAIL $name: accepted"; exit 1; fi
  ! grep -qE '^(healthy|rolled back)' "$t/out" || { echo "FAIL $name: claimed success"; exit 1; }
  intact && running_again || { echo "FAIL $name"; cat "$t/out" "$t/systemctl"; exit 1; }
  echo "ok   $action: $name" | sed 's/ [0-9a-f]\{40\} [^:]*//'
}
for action in "deploy $one $t/in" rollback; do
  fails "stop failure" 'FAIL_SYSTEMCTL=stop aegis*' FAIL_ONCE=1
  fails "first rename failure" 'FAIL_MV=*/opt/aegis *' FAIL_ONCE=1
  fails "unit or daemon-reload failure" FAIL_SYSTEMCTL=daemon-reload FAIL_ONCE=1
  fails "restart failure" 'FAIL_SYSTEMCTL=restart aegis.service' FAIL_ONCE=1
  fails "public share decommission failure" 'FAIL_SYSTEMCTL=disable*' FAIL_ONCE=1
done
action="deploy $one $t/in"
fails "release extraction failure" 'FAIL_TAR=*-xzf*'
fails "older release rename failure" 'FAIL_MV=*/opt/aegis.previous */opt/aegis.older' FAIL_ONCE=1
fails "promotion failure" 'FAIL_MV=*/opt/aegis.new */opt/aegis' FAIL_ONCE=1
fails "unit install failure" 'FAIL_MV=*aegis.service.new *' FAIL_ONCE=1
fails "health failure" FAIL_SHA=$one
fails "enable failure" 'FAIL_SYSTEMCTL=enable*' FAIL_ONCE=1
fails "missing SQLite load" FAIL_SQLITE=1
action=rollback
fails "second rename failure" 'FAIL_MV=*/opt/aegis.previous */opt/aegis' FAIL_ONCE=1
fails "third rename failure" 'FAIL_MV=*/opt/aegis.swap */opt/aegis.previous' FAIL_ONCE=1
fails "health failure" FAIL_SHA=$three
fails "previous SQLite does not load" FAIL_SQLITE=1
mv "$t/nodes/v26.15.1" "$t/gone"; fails "previous runtime missing"
cp "$t/node24" "$t/nodes/v26.15.1"; fails "previous runtime is another version"; mv "$t/gone" "$t/nodes/v26.15.1"
: > "$t/systemctl"; run rollback; ! grep -q '^restart aegis-share' "$t/systemctl" || exit 1; run rollback
echo "ok   rollback keeps public sharing decommissioned"
# Recovery that itself fails keeps every copy and names them.
if (export 'FAIL_MV=*/opt/aegis.previous */opt/aegis'; FAIL_SHA=$one; PATH="$t/bin:$PATH" AEGIS_ROOT=$r AEGIS_HEALTH_TRIES=1 FAIL_SHA=$one bash "$here/ci/install-release.sh" deploy $one "$t/in" >"$t/out" 2>&1); then exit 1; fi
grep -q "$r/opt/aegis.previous" "$t/out"; [ "$(cat "$r/opt/aegis.previous/current.sha")" = $two ]; [ "$(cat "$r/opt/aegis.older/current.sha")" = $three ]
if run deploy $one "$t/in"; then echo "interrupted state accepted"; exit 1; fi
[ "$(cat "$r/opt/aegis.older/current.sha")" = $three ]
echo "ok   failed recovery keeps the copies and the next run refuses"
# First install that fails: no service left behind, data kept.
rm -rf "$r" "$t/failed"; mkdir -p "$r"; : > "$t/inactive"; : > "$t/systemctl"
if FAIL_SHA=$one run deploy $one "$t/in"; then exit 1; fi
[ ! -e "$r/opt/aegis" ]; [ ! -e "$unit" ]; grep -q '^disable' "$t/systemctl"; [ -d "$r/projects/aegis-private/state/data" ]
echo "ok   failed first install leaves no service and keeps the data"

# The in-app update path reuses the release swap/health helpers without host reconciliation.
rm -rf "$r" "$t/failed" "$t/inactive"; mkdir -p "$r"; run deploy $two "$t/in"
printf 'persistent configuration\n' > "$r/projects/aegis-private/state/data/keep"
: > "$t/systemctl"; run prepare $three "$t/in" v2026.12.000003 || { cat "$t/last-run"; exit 1; }
[ "$(now)" = "$two" ] && [ -d "$r/opt/aegis.new" ]
if run prepare $one "$t/in" v2026.12.000004; then echo "second prepared app update accepted"; exit 1; fi
run activate || { cat "$t/last-run"; exit 1; }
[ "$(now)" = "$three" ] && [ "$(cat "$r/opt/aegis/release")" = v2026.12.000003 ]
[ "$(cat "$r/opt/aegis.previous/current.sha")" = "$two" ] && [ "$(cat "$r/projects/aegis-private/state/data/keep")" = 'persistent configuration' ]
! grep -q '^apt-get ' "$t/systemctl" || exit 1
echo "ok   app update promotes the verified release and preserves host state without APT"
: > "$t/systemctl"
run prepare $one "$t/in" v2026.12.000004
if (FAIL_SHA=$one run activate); then echo "unhealthy app update accepted"; exit 1; fi
[ "$(now)" = "$three" ] && [ "$(cat "$r/opt/aegis.previous/current.sha")" = "$two" ]
[ "$(cat "$r/projects/aegis-private/state/data/keep")" = 'persistent configuration' ]
echo "ok   unhealthy app update restores the previous release and keeps persistent state"

eval "$(sed -n '/^ensure_nfs_services() {/,/^}/p' "$here/install-webui.sh")"
nfs_test() ( # <package status> [failing command]
  : > "$t/nfs-calls"; status=$1; failing=${2:-}
  log() { :; }; fail() { echo "$*" >&2; exit 1; }
  configure_nfs_threads() { echo threads >> "$t/nfs-calls"; }
  dpkg-query() { echo "$status"; }
  command() { [ "$status" = 'install ok installed' ]; }
  apt-get() { echo "apt-get $*" >> "$t/nfs-calls"; [ "$failing" != apt ] || return 1; status='install ok installed'; }
  systemctl() { echo "systemctl $*" >> "$t/nfs-calls"; [ "$failing" != "$1" ]; }
  set -e
  ensure_nfs_services
)
nfs_test 'install ok installed'
! grep -q '^apt-get ' "$t/nfs-calls" || exit 1
echo "ok   present NFS server is not reinstalled"
nfs_test 'unknown ok not-installed'
grep -q '^apt-get install -y --no-install-recommends --reinstall nfs-kernel-server nfs-common$' "$t/nfs-calls"
grep -q '^threads$' "$t/nfs-calls"; grep -q '^systemctl enable --now nfs-kernel-server$' "$t/nfs-calls"
echo "ok   missing NFS server is installed, configured and started"
for failing in apt is-active; do
  status='unknown ok not-installed'
  # not inside `if`: that would switch off set -e in the function under test
  set +e; nfs_test "$status" "$failing" >/dev/null 2>&1; rc=$?; set -e
  [ "$rc" -ne 0 ] || { echo "NFS failure accepted: $failing"; exit 1; }
done
echo "ok   failed NFS repair or activation is rejected"
