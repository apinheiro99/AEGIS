#!/usr/bin/env bash
# Prints the path of the Node to use. Never writes over files that belong to the system packages.
#   node-runtime.sh            the newest release the dependencies support
#   node-runtime.sh vX.Y.Z     exactly the release a package was built with
#   node-runtime.sh --check vX.Y.Z   only says whether that release is supported
# A runtime that is already on the host is used as it is. Otherwise APT, when it offers that very
# release, else the official build (checksum verified) in its own versioned directory.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
SYSTEM_NODE=${SYSTEM_NODE:-/usr/bin/node}
PREFIX=${NODE_PREFIX:-/usr/local/lib/nodejs}
# Source checkout, else the release package.
MANIFEST=$here/../packages/backend/package-lock.json
[ -f "$MANIFEST" ] || MANIFEST=$here/../backend/package-lock.json
MANIFEST=${AEGIS_MANIFEST:-$MANIFEST}
DIST=https://nodejs.org/dist

die() { echo "node-runtime: $*" >&2; exit 1; }
# Majors the native module (better-sqlite3) declares. None readable means nothing is supported.
majors() {
  sed -n '/"node_modules\/better-sqlite3": {/,/"node": *"/p' "$MANIFEST" 2>/dev/null |
    tail -n 1 | grep -oE '[0-9]+\.x' | cut -d. -f1 | sort -n || true
}
max_major() { majors | tail -n 1; }
# A declared major; the CLI also needs 22.12 or newer.
supported() {
  [[ $1 =~ ^v([0-9]+)\.([0-9]+)\.[0-9]+$ ]] || return 1
  local major=${BASH_REMATCH[1]} minor=${BASH_REMATCH[2]}
  grep -qx "$major" <<<"$(majors)" && ((major > 22 || (major == 22 && minor >= 12)))
}
usable() {
  local bin
  bin=$(dirname "$1")
  [ -x "$1" ] && [ -x "$bin/npm" ] && [ "$("$1" -v 2>/dev/null)" = "$2" ] && PATH="$bin:$PATH" "$bin/npm" -v >/dev/null 2>&1
}
release_file() { awk '$2 ~ /^node-v[0-9]+\.[0-9]+\.[0-9]+-linux-x64\.tar\.xz$/ {print $2; exit}' <<<"$1"; }

if [ "${1:-}" = --check ]; then
  supported "${2:-}" || die "Node ${2:-} is not supported by the dependencies"
  exit 0
fi

# APT only fills an empty place: an existing system Node may be the one an installed release runs on.
# APT's candidate as vX.Y.Z, without epoch and packaging suffix.
apt_candidate() {
  apt-cache policy nodejs 2>/dev/null | awk '/Candidate:/ {print $2}' | sed 's/^[0-9]*://; s/[-+~].*//; s/^/v/' || true
}
from_apt() {
  apt-get install -y -q nodejs npm >&2
  local got
  got=$("$SYSTEM_NODE" -v 2>/dev/null) || got=
  supported "$got" && usable "$SYSTEM_NODE" "$got" && { [ -z "${1:-}" ] || [ "$got" = "$1" ]; } ||
    die "APT did not provide a working Node with npm"
  echo "$SYSTEM_NODE"
}

want=${1:-}
sums=
if [ -z "$want" ]; then
  # A compatible system Node, then a compatible APT one, then the newest official release.
  got=$("$SYSTEM_NODE" -v 2>/dev/null) || got=
  if supported "$got" && usable "$SYSTEM_NODE" "$got"; then echo "$SYSTEM_NODE"; exit 0; fi
  if [ ! -e "$SYSTEM_NODE" ] && supported "$(apt_candidate)"; then from_apt; exit 0; fi
  max=$(max_major)
  [ -n "$max" ] || die "cannot tell the supported Node from $MANIFEST"
  sums=$(curl -fsSL "$DIST/latest-v$max.x/SHASUMS256.txt") || die "could not read the Node $max releases"
  want=$(release_file "$sums" | sed -n 's/^node-\(v[0-9.]*\)-linux-x64\.tar\.xz$/\1/p')
  supported "$want" || die "no supported release found"
else
  supported "$want" || die "Node $want is not supported by the dependencies in $MANIFEST"
fi
dir=node-$want-linux-x64
managed=$PREFIX/$dir/bin/node

for node in "$SYSTEM_NODE" "$managed"; do
  if usable "$node" "$want"; then echo "$node"; exit 0; fi
done

if [ ! -e "$SYSTEM_NODE" ] && [ "$(apt_candidate)" = "$want" ]; then from_apt "$want"; exit 0; fi

[ ! -e "$PREFIX/$dir" ] || die "$PREFIX/$dir exists and is not a working Node $want; check it and remove it"
[ -n "$sums" ] || sums=$(curl -fsSL "$DIST/$want/SHASUMS256.txt") || die "could not read the Node $want release"
file=$(release_file "$sums")
[ "$file" = "$dir.tar.xz" ] || die "unexpected release metadata for $want"
mkdir -p "$PREFIX"
tmp=$(mktemp -d "$PREFIX/.tmp.XXXXXX")
trap 'rm -rf "${tmp:?}"' EXIT
curl -fsSL -o "$tmp/$file" "$DIST/$want/$file" || die "could not download $file"
(cd "$tmp" && grep " $file\$" <<<"$sums" | sha256sum -c --status) || die "checksum mismatch for $file"
tar -xJf "$tmp/$file" -C "$tmp" || die "could not extract $file"
usable "$tmp/$dir/bin/node" "$want" || die "the download does not provide Node $want with npm"
mv "$tmp/$dir" "$PREFIX/$dir"
echo "$managed"
