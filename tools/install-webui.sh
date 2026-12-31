#!/usr/bin/env bash
# Sets up a fresh Debian 12/13 or Ubuntu 24.04 host to run AEGIS end to end: system
# package dependencies, the NonRAID kernel driver + nmdctl (built from source, see
# NONRAID_REPO_URL below), AEGIS itself, and starts every service involved. Safe to
# re-run for updates afterward: apt-get install skips already-installed packages, the driver step
# always re-pulls and rebuilds from bare upstream's main branch tip (no version tags exist there -
# see its own comment below for why this can't just skip-if-already-built like mergerfs/Node below
# do), this checkout's own node_modules is never touched (a staged copy in /opt is pruned instead),
# and it always ends with `systemctl restart` so first-install and every later update take the same
# code path.
#
# Run from inside a AEGIS checkout, as root:
#   sudo tools/install-webui.sh
#
# To re-run just one part instead of the whole thing (e.g. iterating on the backend build without
# re-running apt/mergerfs/the driver build each time), pass one or more --step flags:
#   sudo tools/install-webui.sh --step build_backend --step stage_install
# A trailing "+" on a step name means "this step and everything after it", for resuming a run
# that got through the slow early steps already:
#   sudo tools/install-webui.sh --step build_backend+
#   sudo tools/install-webui.sh --list-steps   # see available step names

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/packages/backend"
INSTALL_ROOT=/opt/aegis
MERGERFS_MIN="2.42.0"
# The kernel minor line (major.minor, e.g. "6.12") this install targets - see pin_kernel_minor()
# below for what this actually does. Bump this deliberately, in its own AEGIS commit/
# release, only once build_nonraid_driver() is confirmed to build clean against the new minor.
# Existing installs pick up a bumped value the same way they pick up any other install-webui.sh
# change - via Settings -> Update's "AEGIS" component, which re-runs pin_kernel_minor as
# part of applying that update (see packages/backend/src/update/apply.ts's applyWebuiUpdate).
KERNEL_TARGET_MINOR="6.12"
NONRAID_REPO_URL="https://github.com/qvr/nonraid.git"
NONRAID_SRC_DIR=/usr/src/nonraid
ARRAY_DATA_GROUP=users
ARRAY_DATA_GID=100
ARRAY_DATA_USER=user
ARRAY_DATA_UID=99
SHARED_PKG_DIR="$REPO_ROOT/packages/shared"
NFSD_THREADS=32
LOG_DIR=/var/log/aegis
LOG_FILE="$LOG_DIR/install-$(date +%Y%m%d-%H%M%S).log"
# The exact commit SHA of qvr/nonraid main that build_nonraid_driver() last successfully installed
# - see packages/backend/src/update/service.ts's matching NONRAID_DRIVER_VERSION_FILE comment.
NONRAID_DRIVER_VERSION_FILE=/etc/nonraid/driver-version

log() { echo "==> $*"; }
fail() {
  echo "ERROR: $*" >&2
  exit 1
}

require_root() {
  [ "$(id -u)" = 0 ] || fail "must be run as root (sudo tools/install-webui.sh)."
}

# Every run's full output (this script's own `log`/`fail` lines plus every command it invokes)
# is captured to $LOG_FILE, not just whatever's still visible in the terminal — useful after the
# fact for a failed run, or one kicked off non-interactively. Still prints to stdout/stderr as
# before via tee, so nothing about running it interactively changes.
setup_logging() {
  mkdir -p "$LOG_DIR"
  exec > >(tee -a "$LOG_FILE") 2>&1
  log "Logging this run to $LOG_FILE"
}

# AEGIS itself runs as root (see aegis.service — no User= override), the same way
# other single-appliance array OS designs work, so there's no separate service account to provision
# here. What still needs a fixed identity is array/pool/cache data ownership: this app chowns and
# sets a default ACL for $ARRAY_DATA_USER:$ARRAY_DATA_GROUP on that data (see
# shares/applier/realApplier.ts's provisionArrayDir() and cache/mount.ts's mountCache()) — the
# classic linuxserver.io nobody:users (99:100) convention most Community-Apps containers
# already default their own PUID/PGID to. Named "user" rather than "nobody" since Debian's own
# nobody account is a fixed uid 65534, not 99 — that name's already taken.
ensure_array_data_account() {
  log "Checking for the $ARRAY_DATA_USER:$ARRAY_DATA_GROUP ($ARRAY_DATA_UID:$ARRAY_DATA_GID) account"
  if ! getent group "$ARRAY_DATA_GROUP" >/dev/null 2>&1; then
    groupadd -g "$ARRAY_DATA_GID" "$ARRAY_DATA_GROUP"
  else
    existing_gid="$(getent group "$ARRAY_DATA_GROUP" | cut -d: -f3)"
    [ "$existing_gid" = "$ARRAY_DATA_GID" ] || fail "group '$ARRAY_DATA_GROUP' already exists with gid $existing_gid, not the expected $ARRAY_DATA_GID."
  fi
  if ! id "$ARRAY_DATA_USER" >/dev/null 2>&1; then
    useradd -u "$ARRAY_DATA_UID" -g "$ARRAY_DATA_GID" -M -s /usr/sbin/nologin "$ARRAY_DATA_USER"
  else
    existing_uid="$(id -u "$ARRAY_DATA_USER")"
    [ "$existing_uid" = "$ARRAY_DATA_UID" ] || fail "user '$ARRAY_DATA_USER' already exists with uid $existing_uid, not the expected $ARRAY_DATA_UID."
  fi
}

install_system_packages() {
  log "Updating package lists"
  apt-get update -qq

  log "Installing system dependencies"
  # Everything AEGIS's own features shell out to at runtime — see ../knowledge-base/03_Delivery/Production_Requirements.md (this
  # script runs from tools/) for the authoritative list and why each one's needed — plus git/dkms/
  # build-essential, needed only by this script itself to build the NonRAID kernel driver from
  # source below (linux-headers-amd64 further down this same list is the other half of that: DKMS
  # needs matching headers for whatever kernel is actually running). Installed up front so every
  # feature works immediately after this script finishes, not just whichever ones a fresh install
  # happens to touch first. apt-get install is naturally idempotent — already-installed packages
  # are just skipped.
  apt-get install -y \
    openssl dkms build-essential \
    smartmontools hdparm hd-idle \
    xfsprogs parted acl \
    linux-headers-amd64

  # Separate --no-install-recommends call for the packages whose recommends are pure bloat for this
  # app's headless, scripted use rather than something it (or a human at the console) actually
  # benefits from: samba's own samba-ad-dc is a full Active Directory domain controller (Kerberos,
  # LDAP, a DNS server) that this app has no use for at all — it only does plain file sharing via
  # smb.conf — plus python3-samba (net-command admin tooling this app never shells out to, it uses
  # smbd/nmbd/smbpasswd directly). e2fsprogs-l10n is pure localization data. curl's bash-completion
  # and git's less/ssh-client/patch are interactive-shell/SSH-remote conveniences this script's own
  # scripted HTTPS clone and non-interactive `git log`/`git diff` calls never need — patch
  # specifically is what got removed as a dependency entirely when this script switched to building
  # from source, so silently pulling it back in as an unused transitive recommend would undo that.
  apt-get install -y --no-install-recommends \
    curl git e2fsprogs xz-utils \
    samba nfs-kernel-server
}

# Existing installations may predate or have lost the ACL utilities. Keep this narrow repair
# callable by the release deploy path without rerunning the full host installer.
ensure_acl_tools() {
  command -v setfacl >/dev/null 2>&1 && return
  log "Installing missing ACL utilities"
  apt-get update -qq
  apt-get install -y acl
  command -v setfacl >/dev/null 2>&1 || fail "acl package installed but setfacl is unavailable"
}

# Existing release deployments can outlive a removed or damaged Samba package. Keep package and
# systemd unit recovery here, with the rest of the host service setup, rather than in CI or backend.
ensure_samba_services() {
  local package_status="" repaired=0 unit load_state
  if ! package_status=$(dpkg-query -W -f='${Status}' samba 2>/dev/null) ||
    [ "$package_status" != "install ok installed" ]; then
    log "Installing missing Samba package"
    apt-get update -qq
    UCF_FORCE_CONFFOLD=1 apt-get install -y --no-install-recommends samba
    repaired=1
  elif ! command -v smbd >/dev/null 2>&1 || ! command -v nmbd >/dev/null 2>&1 ||
    [ "$(systemctl show --property=LoadState --value smbd.service 2>/dev/null || true)" != loaded ] ||
    [ "$(systemctl show --property=LoadState --value nmbd.service 2>/dev/null || true)" != loaded ]; then
    log "Restoring missing Samba package files"
    apt-get update -qq
    UCF_FORCE_CONFFOLD=1 apt-get install -y --no-install-recommends --reinstall samba
    repaired=1
  fi

  if [ "$repaired" -eq 1 ]; then systemctl daemon-reload; fi
  command -v smbd >/dev/null 2>&1 || fail "Samba package is installed but smbd is unavailable"
  command -v nmbd >/dev/null 2>&1 || fail "Samba package is installed but nmbd is unavailable"
  for unit in smbd.service nmbd.service; do
    load_state=$(systemctl show --property=LoadState --value "$unit" 2>/dev/null || true)
    [ "$load_state" = loaded ] || fail "Samba package is installed but $unit is unavailable"
  done
  systemctl enable --now smbd nmbd || fail "Could not enable and start Samba services"
  systemctl is-active --quiet smbd.service || fail "smbd.service is not active after reconciliation"
  systemctl is-active --quiet nmbd.service || fail "nmbd.service is not active after reconciliation"
}

# Same reason as ensure_samba_services: hosts installed earlier can lack the NFS server.
ensure_nfs_services() {
  if [ "$(dpkg-query -W -f='${Status}' nfs-kernel-server 2>/dev/null || true)" != "install ok installed" ] ||
    ! command -v exportfs >/dev/null 2>&1 || ! command -v mount.nfs >/dev/null 2>&1; then
    log "Installing missing NFS server packages"
    apt-get update -qq || fail "apt-get update failed"
    UCF_FORCE_CONFFOLD=1 apt-get install -y --no-install-recommends --reinstall nfs-kernel-server nfs-common ||
      fail "Could not install the NFS server"
    systemctl daemon-reload
    configure_nfs_threads
  fi
  systemctl enable --now nfs-kernel-server || fail "Could not enable and start the NFS server"
  systemctl is-active --quiet nfs-server.service || fail "nfs-server.service is not active after reconciliation"
}

# Pins kernel packages to the KERNEL_TARGET_MINOR line above (e.g. 6.12.x) and installs/upgrades to
# the newest patch release apt currently has within it - both parts driven by the same pin file, so
# "which minor" and "let patches float" are one mechanism, not two. Why pin at all: the NonRAID
# driver is built via DKMS against the exact running kernel's ABI (see build_nonraid_driver()
# below) - an unattended jump to a new minor (a routine apt upgrade would otherwise be free to make)
# could leave the module unable to load until manually rebuilt. A patch-level bump within the same
# minor doesn't have that problem (DKMS's own dpkg trigger rebuilds automatically on every kernel
# package install) and is exactly what stays allowed - both right here and via any later apt
# upgrade/unattended-upgrades run, since it's the pin file's own priority that prefers the whole
# minor *line*, not one specific version.
#
# A deliberate minor-version bump only ever happens by raising KERNEL_TARGET_MINOR itself, in its
# own AEGIS release - see that constant's own comment for why. This function just applies
# whatever it's currently set to.
#
# Debian-specific (linux-image-amd64/linux-headers-amd64 are Debian's own kernel meta-package
# names - Ubuntu's are different, e.g. linux-image-generic) - skips with a clear log line rather
# than guessing at unverified naming on any other distro. Safe to re-run: this is exactly what
# Settings -> Update's "AEGIS" component re-runs to pick up a bumped KERNEL_TARGET_MINOR.
pin_kernel_minor() {
  if ! apt-cache show linux-image-amd64 >/dev/null 2>&1; then
    log "linux-image-amd64 not available (not Debian's kernel meta-package naming) - skipping kernel version pin."
    return
  fi

  log "Pinning kernel packages to the ${KERNEL_TARGET_MINOR}.x line"
  cat > /etc/apt/preferences.d/nonraid-kernel-pin <<EOF
# Managed by AEGIS's install-webui.sh - regenerated on every install/update run. Do not
# hand-edit; changes here get overwritten. See pin_kernel_minor() in tools/install-webui.sh.
Package: linux-image-amd64 linux-image-*-amd64 linux-headers-amd64 linux-headers-*-amd64 linux-headers-*-common
Pin: version ${KERNEL_TARGET_MINOR}.*
Pin-Priority: 990

Package: linux-image-amd64 linux-image-*-amd64 linux-headers-amd64 linux-headers-*-amd64 linux-headers-*-common
Pin: version *
Pin-Priority: -1
EOF

  log "Installing/upgrading to the newest available ${KERNEL_TARGET_MINOR}.x kernel"
  apt-get update -qq
  apt-get install -y linux-image-amd64 linux-headers-amd64
}

# samba's own postinst drops a stock sample smb.conf with [homes]/[printers]/[print$] shares
# enabled by default - this app has no printer-sharing feature and no per-Unix-user
# home-directory concept, so those just show up as unexplained noise ("nobody", "print$") in
# network-browse tools alongside the shares actually configured through the app. Replace it with
# AEGIS's own minimal smb.conf instead - same managed-shares markers
# (packages/backend/src/shares/applier/realApplier.ts), just without the unused stock sections above them.
# If a smb.conf from a previous install already has shares written into those markers, preserve
# that block rather than blowing it away - only the static [global] section actually needs
# refreshing.
install_smb_conf() {
  log "Installing smb.conf"
  local smb_conf="${1:-/etc/samba/smb.conf}"
  local smb_template="$REPO_ROOT/tools/config/smb.conf"
  local managed_begin='# === aegis:managed-shares:begin ==='
  local managed_end='# === aegis:managed-shares:end ==='
  local legacy_begin='# === nonraid-webui:managed-shares:begin ==='
  local legacy_end='# === nonraid-webui:managed-shares:end ==='
  local begin_marker=''
  local end_marker=''
  # One-time backup of whatever was there before AEGIS ever touched this file.
  if [ -f "$smb_conf" ] && [ ! -f "$smb_conf.orig" ]; then
    cp "$smb_conf" "$smb_conf.orig"
  fi
  if [ -f "$smb_conf" ]; then
    if grep -Fq "$managed_begin" "$smb_conf" && grep -Fq "$managed_end" "$smb_conf"; then
      begin_marker=$managed_begin
      end_marker=$managed_end
    elif grep -Fq "$legacy_begin" "$smb_conf" && grep -Fq "$legacy_end" "$smb_conf"; then
      begin_marker=$legacy_begin
      end_marker=$legacy_end
    fi
  fi
  if [ -n "$begin_marker" ]; then
    local smb_tmp
    smb_tmp="$(mktemp)"
    sed -n "1,/$managed_begin/p" "$smb_template" >"$smb_tmp"
    sed -n "/$begin_marker/,/$end_marker/p" "$smb_conf" | sed '1d;$d' >>"$smb_tmp"
    sed -n "/$managed_end/,\$p" "$smb_template" >>"$smb_tmp"
    install -m 644 "$smb_tmp" "$smb_conf"
    rm -f "$smb_tmp"
  else
    install -m 644 "$smb_template" "$smb_conf"
  fi
}

# Debian ships nfsd at 16 threads by default (an improvement over older releases' default of 8,
# but still conservative for a NAS expected to serve several clients/streams at once) - bumping
# it is a plain concurrency win with no correctness/durability tradeoff, unlike exports' sync vs
# async (left alone - see packages/backend/src/shares/applier/realApplier.ts's writeExportsBlock() for why
# every export stays `sync`). `nfsconf --set` is the package-sanctioned way to edit /etc/nfs.conf
# - idempotent and comment-aware, unlike hand-rolled sed against a file nfs-kernel-server itself
# also owns. Only takes effect on nfs-kernel-server's next (re)start, done in enable_services.
configure_nfs_threads() {
  log "Setting nfsd thread count to $NFSD_THREADS"
  nfsconf --set nfsd threads "$NFSD_THREADS"
}

# Debian's repo package versions like "2.40.2-5"; the upstream release .deb versions like
# "2.42.0~debian-trixie" — the "~" sorts *before* nothing in Debian's own version ordering, so
# comparing the raw string against a bare "2.42.0" would wrongly conclude an already-correct
# install needs reinstalling every single run. Stripping everything from the first "~" onward
# before comparing (confirmed live against dpkg --compare-versions) avoids that.
ensure_mergerfs() {
  log "Checking mergerfs (needs $MERGERFS_MIN+ — Debian's own repo package is older and accepts an invalid High-water policy setting that crashes on the first write, see knowledge-base/03_Delivery/Production_Requirements.md)"
  local mergerfs_current mergerfs_current_bare
  mergerfs_current="$(dpkg-query -W -f='${Version}' mergerfs 2>/dev/null || true)"
  mergerfs_current_bare="${mergerfs_current%%~*}"
  if [ -n "$mergerfs_current" ] && dpkg --compare-versions "${mergerfs_current_bare:-0}" ge "$MERGERFS_MIN"; then
    log "mergerfs $mergerfs_current already installed and new enough"
  else
    local arch mergerfs_deb_url mergerfs_tmp
    arch="$(dpkg --print-architecture)"
    log "Installing mergerfs from the upstream GitHub release (arch: $arch)"
    mergerfs_deb_url="$(curl -fsSL https://api.github.com/repos/trapexit/mergerfs/releases/latest |
      grep -oP '"browser_download_url":\s*"\K[^"]+debian-trixie_'"$arch"'\.deb' | head -1)"
    [ -n "$mergerfs_deb_url" ] || fail "Could not find a mergerfs debian-trixie_$arch.deb in the latest GitHub release — check https://github.com/trapexit/mergerfs/releases manually."
    mergerfs_tmp="$(mktemp --suffix=.deb)"
    curl -fsSL -o "$mergerfs_tmp" "$mergerfs_deb_url"
    apt-get install -y "$mergerfs_tmp"
    rm -f "$mergerfs_tmp"
  fi
}

# tools/node-runtime.sh owns the choice and the installation of Node.
ensure_node() {
  log "Checking Node.js"
  NODE_BIN="$(bash "$REPO_ROOT/tools/node-runtime.sh")" || fail "no usable Node.js"
  PATH="$(dirname "$NODE_BIN"):$PATH"
  export PATH
}

# The units start Node through $INSTALL_ROOT/node.
link_node() {
  local node
  node="$(bash "$REPO_ROOT/tools/node-runtime.sh")" || fail "no usable Node.js"
  ln -sfn "$node" "$INSTALL_ROOT/node"
}

# Versioning convention for this component: qvr/nonraid is bare upstream with no version tags at
# all, so track main's tip commit directly instead (AEGIS itself keeps the tag convention -
# see packages/backend/src/update/service.ts's top comment).
fetch_nonraid_source() {
  log "Fetching NonRAID from $NONRAID_REPO_URL (main branch tip)"
  if [ -d "$NONRAID_SRC_DIR/.git" ]; then
    # An existing checkout upgrading from an older install-webui.sh may still have `origin`
    # pointed at the old fork - always resync it so this actually switches.
    git -C "$NONRAID_SRC_DIR" remote set-url origin "$NONRAID_REPO_URL"
    # A failed fetch isn't fatal here (unlike the fresh-clone branch below): warn and keep building
    # from whatever's already checked out rather than aborting the whole install.
    if git -C "$NONRAID_SRC_DIR" fetch origin main; then
      log "Checking out origin/main"
      git -C "$NONRAID_SRC_DIR" checkout --detach FETCH_HEAD
      chown -R root:root "$NONRAID_SRC_DIR"
    else
      log "Could not reach $NONRAID_REPO_URL (offline?) — building from the existing checkout at $NONRAID_SRC_DIR as-is"
    fi
  else
    rm -rf "$NONRAID_SRC_DIR"
    git clone --branch main "$NONRAID_REPO_URL" "$NONRAID_SRC_DIR"
    chown -R root:root "$NONRAID_SRC_DIR"
  fi
}

build_nonraid_driver() {
  local nonraid_version kversion dkms_src_dir
  nonraid_version="$(grep '^PACKAGE_VERSION=' "$NONRAID_SRC_DIR/dkms.conf" | cut -d= -f2)"
  kversion="$(uname -r)"
  [ -n "$nonraid_version" ] || fail "Could not read PACKAGE_VERSION from $NONRAID_SRC_DIR/dkms.conf"

  log "Building and installing the NonRAID kernel module via DKMS ($nonraid_version for $kversion)"
  # Always rebuilds from whatever was just pulled, rather than skipping when dkms already has this
  # exact module+version+kernel combination installed (the pattern mergerfs/Node above use): this is
  # a personal fork under active iteration, and a real fix landing here won't reliably come with a
  # PACKAGE_VERSION bump every time — skip-if-present would silently keep running stale, already-
  # superseded driver code after a `git pull`-only update. dkms remove is a no-op (the `|| true`)
  # the first time this ever runs, when nothing is registered yet.
  dkms_src_dir="/usr/src/nonraid-dkms-$nonraid_version"
  dkms remove "nonraid-dkms/$nonraid_version" -k "$kversion" >/dev/null 2>&1 || true
  rm -rf "$dkms_src_dir"
  mkdir -p "$dkms_src_dir"
  cp -r "$NONRAID_SRC_DIR/md_nonraid" "$NONRAID_SRC_DIR/raid6" "$NONRAID_SRC_DIR/dkms.conf" "$NONRAID_SRC_DIR/Makefile" "$dkms_src_dir/"
  dkms install "nonraid-dkms/$nonraid_version" -k "$kversion"

  # Stamped only now, after `dkms install` has actually succeeded, so AEGIS's update-check
  # UI never claims a commit is installed when the build that would install it failed partway.
  local installed_commit
  installed_commit="$(git -C "$NONRAID_SRC_DIR" rev-parse HEAD)"
  mkdir -p "$(dirname "$NONRAID_DRIVER_VERSION_FILE")"
  echo "$installed_commit" > "$NONRAID_DRIVER_VERSION_FILE"
}

# Kept as its own canonical step (unchanged name/position) for a full install - just a thin wrapper
# now that fetch/build are independently callable, e.g. by update_driver below.
install_nonraid_driver() {
  fetch_nonraid_source
  build_nonraid_driver
}

install_nmdctl() {
  log "Installing nmdctl"
  install -m 755 "$NONRAID_SRC_DIR/tools/nmdctl" /usr/local/bin/nmdctl
}

install_nonraid_systemd_units() {
  log "Installing the NonRAID systemd units"
  install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid.service" /etc/systemd/system/nonraid.service
  install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid-notify.service" /etc/systemd/system/nonraid-notify.service
  install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid-notify.timer" /etc/systemd/system/nonraid-notify.timer
  install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid-parity-check.service" /etc/systemd/system/nonraid-parity-check.service
  install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid-parity-check.timer" /etc/systemd/system/nonraid-parity-check.timer
  if [ ! -e /etc/default/nonraid ]; then
    install -m 644 "$NONRAID_SRC_DIR/tools/systemd/nonraid.default" /etc/default/nonraid
  else
    log "/etc/default/nonraid already exists — leaving it as-is"
  fi
  # The array module MUST be loaded by nonraid.service with super=$SUPER.
  # Loading md_nonraid/nonraid from modules-load.d first leaves sbName=(null), so
  # every topology change exists only in RAM and disappears on reboot/backend restart.
  # Remove only exact legacy autoload entries; unrelated modules stay untouched.
  if [ -d /etc/modules-load.d ]; then
    for f in /etc/modules-load.d/*.conf; do
      [ -f "$f" ] || continue
      if grep -Eq '^[[:space:]]*(md_nonraid|nonraid)[[:space:]]*(#.*)?$' "$f"; then
        sed -i -E '/^[[:space:]]*(md_nonraid|nonraid)[[:space:]]*(#.*)?$/d' "$f"
        [ -s "$f" ] || rm -f "$f"
      fi
    done
  fi

  # Remote block devices must exist before NonRAID imports its members. Network
  # ordering is harmless for local-disk installs; NVMe-oF is added only when the
  # host actually has the autoconnect unit/config.
  mkdir -p /etc/systemd/system/nonraid.service.d
  cat >/etc/systemd/system/nonraid.service.d/20-storage-order.conf <<'EOF'
[Unit]
Wants=network-online.target
After=network-online.target
EOF
  if systemctl cat nvmf-autoconnect.service >/dev/null 2>&1 && { [ -s /etc/nvme/discovery.conf ] || [ -s /etc/nvme/config.json ]; }; then
    cat >>/etc/systemd/system/nonraid.service.d/20-storage-order.conf <<'EOF'
Wants=nvmf-autoconnect.service
After=nvmf-autoconnect.service
EOF
  fi

  systemctl daemon-reload
  # Making sure it's actually running right now rather than waiting for a reboot, in case this is a
  # same-session install/rebuild. The notify/parity-check timers are opt-in schedules, not something
  # every install necessarily wants running immediately — enabled (survive a reboot) but not started.
  systemctl enable --now nonraid.service
  systemctl enable nonraid-notify.timer nonraid-parity-check.timer
}

# Kept as its own canonical step (unchanged name/position) for a full install - a thin wrapper now
# that nmdctl/the unit files are independently installable, e.g. by update_script below.
install_nmdctl_and_units() {
  install_nmdctl
  install_nonraid_systemd_units
}

check_required_tools() {
  log "Checking other required tools"
  local tool
  for tool in systemctl npm; do
    command -v "$tool" >/dev/null 2>&1 || fail "'$tool' not found on PATH — required to install."
  done
}

# @aegis/shared (packages/shared/) is a local file dependency; build it before installing backend
# dependencies so npm ci copies the current dist rather than a stale one.
build_shared_package() {
  log "Building @aegis/shared"
  (cd "$SHARED_PKG_DIR" && npm ci && npm run build)
}

build_backend() {
  build_shared_package
  log "Building backend"
  (cd "$BACKEND_DIR" && npm ci && npm run build)
}

build_frontend() {
  log "Building frontend"
  (cd "$REPO_ROOT" && npm ci && npm run build)
}

# Makes $2 an exact copy of the directory $1 (symlinks, modes, times). $2 is only replaced once the
# whole copy exists.
mirror() {
  [ -d "$1" ] || { echo "missing directory: $1" >&2; return 1; }
  # A run that stopped between the two renames left the only copy in .old.
  if [ -e "$2.old" ]; then
    [ ! -e "$2" ] || { echo "unresolved copy: $2.old; check it and remove it" >&2; return 1; }
    mv "$2.old" "$2" || return 1
  fi
  rm -rf "${2:?}.new" || return 1
  cp -a "$1" "$2.new" || { rm -rf "${2:?}.new"; return 1; }
  [ ! -e "$2" ] || mv "$2" "$2.old" || return 1
  if ! mv "$2.new" "$2"; then
    [ ! -e "$2.old" ] || mv "$2.old" "$2" || echo "could not restore; the previous copy is in $2.old" >&2
    return 1
  fi
  rm -rf "${2:?}.old"
}

# @aegis/shared's staged counterpart to build_shared_package(): cp -a preserves
# node_modules/@aegis/shared as the "../../../shared" symlink npm's `file:` dependency is, so the
# package must sit at $INSTALL_ROOT/shared next to backend/.
stage_shared_package() {
  log "Staging @aegis/shared into $INSTALL_ROOT/shared"
  mkdir -p "$INSTALL_ROOT/shared"
  mirror "$SHARED_PKG_DIR/dist" "$INSTALL_ROOT/shared/dist"
  cp "$SHARED_PKG_DIR/package.json" "$INSTALL_ROOT/shared/"
}

stage_backend() {
  stage_shared_package
  log "Staging backend into $INSTALL_ROOT/backend"
  mkdir -p "$INSTALL_ROOT/backend"
  mirror "$BACKEND_DIR/dist" "$INSTALL_ROOT/backend/dist"
  mirror "$BACKEND_DIR/node_modules" "$INSTALL_ROOT/backend/node_modules"
  cp "$BACKEND_DIR/package.json" "$BACKEND_DIR/package-lock.json" "$INSTALL_ROOT/backend/"
  # Pruned in the staged copy only — never in $BACKEND_DIR itself, which would
  # silently strip tsx/typescript out of this checkout's own working
  # node_modules and break `npm run dev`/`npm run typecheck` right after.
  (cd "$INSTALL_ROOT/backend" && npm prune --omit=dev)
}

stage_frontend() {
  log "Staging frontend into $INSTALL_ROOT/frontend-dist"
  mkdir -p "$INSTALL_ROOT/frontend-dist"
  mirror "$REPO_ROOT/dist" "$INSTALL_ROOT/frontend-dist"
}

# Kept as its own canonical step (unchanged name/position) for a full install - a thin wrapper now
# that backend/frontend staging are independently callable, e.g. by update_backend/update_frontend
# below.
stage_install() {
  stage_backend
  stage_frontend
  link_node
}

install_webui_systemd_unit() {
  log "Installing systemd unit"
  install -m 644 "$REPO_ROOT/tools/systemd/aegis.service" /etc/systemd/system/aegis.service
}

start_system_services() {
  log "Starting system services"
  # Explicit rather than relying on each package's postinst to have enabled its service.
  systemctl enable --now smbd nmbd nfs-kernel-server
  # nfs-kernel-server's own ExecReload only re-runs `exportfs -r` (exports, not nfsd itself) -
  # the thread count configure_nfs_threads just wrote to /etc/nfs.conf is only read by rpc.nfsd
  # at its own startup, so an already-running server needs a real restart, not reload, to pick it
  # up. A plain `enable --now` above is a no-op here since the service is already active on a
  # re-run.
  systemctl restart nfs-kernel-server
}

restart_webui() {
  log "Reloading systemd and (re)starting AEGIS"
  systemctl daemon-reload
  local old_active=0
  if systemctl is-active --quiet nonraid-webui.service; then
    old_active=1
    systemctl stop nonraid-webui.service
  fi
  systemctl enable aegis.service
  if ! systemctl restart aegis.service; then
    log "AEGIS start failed; restoring legacy backend service when previously active"
    systemctl disable --now aegis.service >/dev/null 2>&1 || true
    if [ "$old_active" -eq 1 ]; then systemctl restart nonraid-webui.service || true; fi
    fail "AEGIS backend failed to start"
  fi
  # Disable legacy autostart only after the new service successfully starts.
  if [ "$old_active" -eq 1 ]; then systemctl disable nonraid-webui.service; fi
}

# Kept as its own canonical step (unchanged name/position) for a full install - a thin wrapper now
# that the system-services and AEGIS-only restart are independently callable, e.g. by
# update_backend/update_frontend below (which only need the latter, not a full samba/nfs
# restart every time).
start_services() {
  start_system_services
  restart_webui
}

print_summary() {
  echo
  systemctl status aegis.service --no-pager || true
  echo
  log "Done. Visit http://<this-host>/ — first boot shows the admin account setup screen."
  log "Reminder: place AEGIS behind your TLS-terminating reverse proxy and configure trusted proxy settings before exposing it."
}

# Convenience shortcuts for updating one already-installed piece without re-running (or even
# knowing the exact ordering of) the steps that make it up - never part of a full install/update
# run, only ever reached via --step, and none of them touch apt/mergerfs/Node.
update_backend() {
  build_backend
  stage_backend
  restart_webui
}

update_frontend() {
  build_frontend
  stage_frontend
  restart_webui
}

# The kernel module - rebuilds/reinstalls it via DKMS, same as install_nonraid_driver in a full
# run. Deliberately does not unload/reload the *live* module (that's a separate, disruptive
# operation - stops the array - triggered from the app
# itself via Settings > Services, not this script) - a freshly built module on disk takes effect
# on next boot or explicit reload either way.
update_driver() {
  fetch_nonraid_source
  build_nonraid_driver
}

# This script's own repo (AEGIS, $REPO_ROOT - not $NONRAID_SRC_DIR, the separate kernel
# driver checkout update_driver pulls). A plain `git pull` rather than fetch+reset --hard like
# fetch_nonraid_source above: this is the checkout someone's actively developing in, quite possibly
# with local edits/commits of their own, so failing on a conflict instead of silently discarding
# work is the right default here. Only pulls the latest source - run update_backend/update_frontend
# afterward to actually rebuild and redeploy from it.
update_script() {
  log "Fetching AEGIS releases in $REPO_ROOT (tagged releases only)"
  git -C "$REPO_ROOT" fetch --tags
  local latest_tag
  latest_tag="$(git -C "$REPO_ROOT" tag -l 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | head -1)"
  [ -n "$latest_tag" ] || fail "No tagged AEGIS release exists yet - push one (e.g. \`git tag v0.1.0 <commit> && git push origin v0.1.0\`) before updating."
  log "Checking out $latest_tag"
  # A plain checkout (not reset --hard) refuses and fails loudly if it would clobber uncommitted
  # local changes - this is quite possibly a checkout someone's actively developing in, same
  # "don't silently discard work" reasoning fetch_nonraid_source() has for the driver's own repo.
  git -C "$REPO_ROOT" checkout --detach "$latest_tag"
  chown -R root:root "$REPO_ROOT"
}

# A full OS package upgrade (everything apt already has installed, not just the specific packages
# this script itself cares about) - deliberately never part of a normal install/update run, only
# reachable via --step, unlike every apt-get install/upgrade call elsewhere in this file, which
# only ever touches specific named packages. Safe from the one scenario that actually worried us
# here (an unattended kernel *minor* jump breaking the NonRAID driver's DKMS build) regardless of
# whether this runs - pin_kernel_minor's own pin already blocks that on its own. A blanket upgrade
# of everything else installed can still change behavior in smaller ways (a Samba point
# release), which is exactly why this stays an explicit, deliberate action rather than something
# every run does on its own.
update_packages() {
  log "Updating package lists"
  apt-get update -qq
  log "Upgrading installed packages"
  apt-get upgrade -y
}

# Canonical run order, and the full set of names --step accepts - deliberately just the
# "top-level" steps main() would otherwise call directly, not every helper function in this file
# (install_node is internal to ensure_node and wouldn't do anything useful
# run alone, so they're not listed here).
# Copy-only transition for legacy installations. No deletion of the old data or
# credentials: the original installation remains a rollback source. Never overwrite
# a destination that already exists; conflicting state requires manual reconciliation.
migrate_legacy_state() {
  bash "$REPO_ROOT/tools/ci/migrate-legacy-state.sh"
}

STEPS=(
  migrate_legacy_state
  ensure_array_data_account
  install_system_packages
  pin_kernel_minor
  install_smb_conf
  configure_nfs_threads
  ensure_mergerfs
  ensure_node
  install_nonraid_driver
  install_nmdctl_and_units
  check_required_tools
  build_backend
  build_frontend
  stage_install
  install_webui_systemd_unit
  start_services
  print_summary
)

# Valid --step targets deliberately excluded from the canonical STEPS run above:
# update_backend/update_frontend/update_driver/
# update_script/update_packages would be redundant with (and land in a nonsensical spot relative
# to) the canonical steps, which already do everything these call.
SHORTCUTS=(
  ensure_acl_tools
  ensure_samba_services
  ensure_nfs_services
  update_backend
  update_frontend
  update_driver
  update_script
  update_packages
)

usage() {
  cat <<EOF
Usage: $0 [--step NAME]... [--list-steps] [-h|--help]

With no arguments, runs the full install/update end to end.

  --step NAME   Run only this step instead of the full sequence. Repeat to
                run several - they always run in their normal relative
                order, regardless of the order given on the command line.
                A trailing "+" (--step NAME+) means this step and every
                step after it, for resuming a run partway through - only
                valid for the numbered steps below, not a shortcut.
  --list-steps  Print the available step/shortcut names, one per line, and exit.
  -h, --help    Show this help.

Steps, in the order a full run executes them:
$(printf '  %s\n' "${STEPS[@]}")

Shortcuts - never run as part of a full install/update, only reachable via --step
(updating one already-installed piece):
$(printf '  %s\n' "${SHORTCUTS[@]}")
EOF
}

is_valid_step() {
  local name="$1" s
  for s in "${STEPS[@]}" "${SHORTCUTS[@]}"; do
    [ "$s" = "$name" ] && return 0
  done
  return 1
}

is_shortcut() {
  local name="$1" s
  for s in "${SHORTCUTS[@]}"; do
    [ "$s" = "$name" ] && return 0
  done
  return 1
}

# Appends NAME (a plain step) or, for NAME+, every step from NAME through the end of STEPS, onto
# the caller's `selected` array - relies on that being an already-declared array in scope (bash has
# no clean pass-an-array-by-reference short of namerefs, and this is only ever called from main()'s
# own arg-parsing loop, so a global-ish convention is simplest here).
add_selected_step() {
  local raw="$1" name
  if [[ "$raw" == *+ ]]; then
    name="${raw%+}"
    is_valid_step "$name" || fail "unknown step '$name' — see --list-steps."
    is_shortcut "$name" && fail "'$name+' isn't valid - '+' only makes sense on a numbered step, not a shortcut (a shortcut has no fixed position to run 'from')."
    local found=0 s
    for s in "${STEPS[@]}"; do
      if [ "$found" -eq 1 ] || [ "$s" = "$name" ]; then
        found=1
        selected+=("$s")
      fi
    done
  else
    is_valid_step "$raw" || fail "unknown step '$raw' — see --list-steps."
    selected+=("$raw")
  fi
}

main() {
  local -a selected=()
  while [ $# -gt 0 ]; do
    case "$1" in
    --step)
      [ -n "${2:-}" ] || fail "--step requires a step name — see --list-steps."
      add_selected_step "$2"
      shift 2
      ;;
    --list-steps)
      printf '%s\n' "${STEPS[@]}" "${SHORTCUTS[@]}"
      exit 0
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      fail "unknown argument '$1' — see --help."
      ;;
    esac
  done

  require_root
  setup_logging

  local -a to_run=()
  if [ "${#selected[@]}" -eq 0 ]; then
    to_run=("${STEPS[@]}")
  else
    # Walk STEPS (then SHORTCUTS) in canonical order rather than the order --step was given, and
    # drop duplicates from a step passed more than once - so e.g. --step start_services --step
    # ensure_node still builds/starts in a sane order, not literally as typed. Any shortcuts
    # selected run after every plain step, in the order listed in SHORTCUTS.
    local step sel
    for step in "${STEPS[@]}" "${SHORTCUTS[@]}"; do
      for sel in "${selected[@]}"; do
        if [ "$step" = "$sel" ]; then
          to_run+=("$step")
          break
        fi
      done
    done
    log "Running selected step(s) only: ${to_run[*]}"
  fi

  # A selection that builds needs Node on PATH even without ensure_node in it.
  case " ${to_run[*]} " in
  *" ensure_node "*) ;;
  *" build_"* | *" stage_"* | *" update_backend "* | *" update_frontend "* | *" check_required_tools "*) ensure_node ;;
  esac

  for step in "${to_run[@]}"; do
    "$step"
  done
}

main "$@"
