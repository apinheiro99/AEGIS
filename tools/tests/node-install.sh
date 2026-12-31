#!/usr/bin/env bash
# Runs tools/node-runtime.sh against a fake nodejs.org and a fake APT.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
mkdir -p "$t/bin" "$t/sys" "$t/srv"
ok() { echo "ok   $1"; }
printf '{"node_modules/better-sqlite3": {\n "engines": {\n  "node": "22.x || 26.x"\n }\n}}\n' > "$t/lock"
fake_node() { printf '#!/bin/sh\necho %s\n' "$2" > "$1"; chmod +x "$1"; }
# publish <version served> <version the binary reports> [no-npm]
publish() {
  local name=node-$1-linux-x64
  rm -rf "$t/src" "$t/srv"/*; mkdir -p "$t/src/$name/bin"
  fake_node "$t/src/$name/bin/node" "$2"
  [ -n "${3:-}" ] || fake_node "$t/src/$name/bin/npm" 11.0.0

  tar -C "$t/src" -cJf "$t/srv/$name.tar.xz" "$name"
  (cd "$t/srv" && sha256sum "$name.tar.xz" > SHASUMS256.txt)
}
cat > "$t/bin/curl" <<STUB
#!/usr/bin/env bash
echo "\$*" >> "$t/calls"
url=\${@: -1}; out=; [ "\$2" != -o ] || { out=\$3; url=\$4; }
if [ -n "\$out" ]; then cp "$t/srv/\${url##*/}" "\$out"; else cat "$t/srv/\${url##*/}"; fi
STUB
printf '#!/bin/sh\necho "  Candidate: $(cat %s/candidate)"\n' "$t" > "$t/bin/apt-cache"
cat > "$t/bin/apt-get" <<STUB
#!/usr/bin/env bash
echo "apt-get \$*" >> "$t/calls"
printf '#!/bin/sh\necho v26.1.0\n' > "$t/sys/node"; printf '#!/bin/sh\necho 11\n' > "$t/sys/npm"; chmod +x "$t/sys/node" "$t/sys/npm"
STUB
chmod +x "$t/bin/"*
echo "(none)" > "$t/candidate"
run() { PATH="$t/bin:$PATH" SYSTEM_NODE="$t/sys/node" NODE_PREFIX="$t/lib" AEGIS_MANIFEST="$t/lock" bash "$repo/tools/node-runtime.sh" "$@" 2>/dev/null; }
reset() { rm -rf "$t/lib" "$t/sys"/* "$t/calls"; : > "$t/calls"; echo "(none)" > "$t/candidate"; }

reset; publish v26.1.0 v26.1.0
[ "$(run)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]; grep -q '/dist/latest-v26.x/' "$t/calls"; [ -z "$(ls "$t/sys")" ]
ok "vendor release of the newest supported major, system path untouched"
: > "$t/calls"; [ "$(run v26.1.0)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]; [ ! -s "$t/calls" ]
ok "a runtime already present needs no network"
reset; fake_node "$t/sys/node" v26.1.0; fake_node "$t/sys/npm" 11.0.0
[ "$(run v26.1.0)" = "$t/sys/node" ]; [ ! -s "$t/calls" ]
fake_node "$t/sys/node" v22.12.0; [ "$(run)" = "$t/sys/node" ]; [ ! -s "$t/calls" ]
ok "compatible system Node is used without network"
reset; fake_node "$t/sys/node" v26.1.0
[ "$(run)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]; [ "$("$t/sys/node")" = v26.1.0 ]
ok "system Node without npm is not used"
reset; echo "26.1.0+dfsg-1" > "$t/candidate"
[ "$(run)" = "$t/sys/node" ]; grep -q '^apt-get install' "$t/calls"
ok "compatible APT candidate is used"
reset; echo "26.1.0+dfsg-1" > "$t/candidate"
[ "$(run v26.1.0)" = "$t/sys/node" ]; grep -q '^apt-get install' "$t/calls"
ok "APT is used for an exact release it offers"
reset; fake_node "$t/sys/node" v22.14.0; fake_node "$t/sys/npm" 11.0.0; echo "26.1.0-1" > "$t/candidate"
[ "$(run v26.1.0)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]; ! grep -q '^apt-get' "$t/calls" || exit 1; [ "$("$t/sys/node")" = v22.14.0 ]
ok "an existing system Node is never replaced through APT"
reset; echo "20.19.2+dfsg-1" > "$t/candidate"
[ "$(run)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]; ! grep -q '^apt-get' "$t/calls" || exit 1
ok "incompatible APT candidate goes to the vendor"
nothing() { if run "$@"; then echo "accepted: $*"; exit 1; fi; [ -z "$(ls -A "$t/lib" 2>/dev/null)" ]; }
reset; echo "$(printf '0%.0s' {1..64})  node-v26.1.0-linux-x64.tar.xz" > "$t/srv/SHASUMS256.txt"; nothing
ok "wrong checksum installs nothing"
reset; echo "<html>" > "$t/srv/SHASUMS256.txt"; nothing; nothing not-a-version
ok "invalid metadata or version installs nothing"
reset; publish v26.1.0 v25.0.0; nothing
ok "wrong executable version installs nothing"
reset; publish v26.1.0 v26.1.0 no-npm; nothing
ok "release without npm installs nothing"
reset; publish v26.1.0 v26.1.0; echo broken > "$t/srv/node-v26.1.0-linux-x64.tar.xz"
(cd "$t/srv" && sha256sum node-v26.1.0-linux-x64.tar.xz > SHASUMS256.txt); nothing
ok "failed extraction leaves nothing behind"
reset; publish v26.1.0 v26.1.0; nothing v24.1.0; nothing v22.11.0; nothing v27.0.0; [ ! -s "$t/calls" ]
ok "unsupported exact version, gap or too old, is refused"
cp "$t/lock" "$t/lock.ok"; rm "$t/lock"; nothing; nothing v26.1.0; echo '{}' > "$t/lock"; nothing v26.1.0; mv "$t/lock.ok" "$t/lock"
ok "missing or empty manifest is refused"
reset; fake_node "$t/sys/node" v26.1.0; printf '#!/bin/sh\nexit 1\n' > "$t/sys/npm"; chmod +x "$t/sys/npm"
[ "$(run v26.1.0)" = "$t/lib/node-v26.1.0-linux-x64/bin/node" ]
ok "a system Node with a broken npm is not used"
reset; mkdir -p "$t/lib/node-v26.1.0-linux-x64"; echo mine > "$t/lib/node-v26.1.0-linux-x64/keep"
if run v26.1.0; then exit 1; fi
[ -e "$t/lib/node-v26.1.0-linux-x64/keep" ]
ok "an invalid managed runtime is never replaced"
mkdir -p "$t/art/tools" "$t/art/backend"; cp "$repo/tools/node-runtime.sh" "$t/art/tools/"; cp "$t/lock" "$t/art/backend/package-lock.json"
bash "$t/art/tools/node-runtime.sh" --check v26.1.0; if bash "$t/art/tools/node-runtime.sh" --check v24.1.0 2>/dev/null; then exit 1; fi
ok "the release package layout finds its manifest"

# The checked-in lockfile, in the layout of the release package.
cp "$repo/packages/backend/package-lock.json" "$t/art/backend/package-lock.json"
declared=$(sed -n '/"node_modules\/better-sqlite3": {/,/"node": *"/p' "$t/art/backend/package-lock.json" | tail -n 1 | grep -oE '[0-9]+\.x' | cut -d. -f1)
[ -n "$declared" ]
for major in $declared; do
  if ((major > 22)); then bash "$t/art/tools/node-runtime.sh" --check "v$major.0.0"; fi
done
for bad in v21.0.0 v22.11.0 "v$(($(sort -n <<<"$declared" | tail -n 1) + 1)).0.0"; do
  if bash "$t/art/tools/node-runtime.sh" --check "$bad" 2>/dev/null; then exit 1; fi
done
ok "the checked-in lockfile decides the supported releases"
