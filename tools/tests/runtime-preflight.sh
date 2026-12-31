#!/usr/bin/env bash
# Deploy preflight with the real node-runtime.sh, the checked-in backend lockfile, the real Node and the real
# better-sqlite3 (npm --prefix packages/backend ci). Only systemctl, curl and host installation are faked.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
modules=$repo/packages/backend/node_modules
[ -d "$modules/better-sqlite3" ] || { echo "missing $modules/better-sqlite3: run npm --prefix packages/backend ci" >&2; exit 1; }
node=$(command -v node); version=$("$node" -v); abi=$("$node" -p process.versions.modules)
mkdir -p "$t/bin" "$t/in" "$t/root/etc/systemd/system"; r=$t/root; touch "$r/etc/systemd/system/nonraid.service"
printf '#!/bin/sh\necho "$*" >> "%s/systemctl"\n' "$t" > "$t/bin/systemctl"
printf '#!/bin/sh\ncase "$*" in *127.0.0.1*) echo "{\\"ok\\":true}" ;; *) exit 22 ;; esac\n' > "$t/bin/curl"
chmod +x "$t/bin/"*

# A package shaped like the release artifact.
pkg=$t/pkg; mkdir -p "$pkg/backend/dist" "$pkg/backend/node_modules" "$pkg/frontend-dist" "$pkg/tools/config"
touch "$pkg/backend/dist/index.js" "$pkg/frontend-dist/index.html"
cp "$repo/tools/config/smb.conf" "$pkg/tools/config/smb.conf"
cat > "$pkg/tools/install-webui.sh" <<'INSTALLER'
#!/bin/sh
set -eu
for arg do
  [ "$arg" = install_smb_conf ] || continue
  script_dir=$(cd "$(dirname "$0")" && pwd)
  mkdir -p "$AEGIS_ROOT/etc/samba"
  cp "$script_dir/config/smb.conf" "$AEGIS_ROOT/etc/samba/smb.conf"
done
INSTALLER
cp "$repo/tools/node-runtime.sh" "$pkg/tools/"; cp "$repo/packages/backend/package-lock.json" "$pkg/backend/"
for m in better-sqlite3 bindings file-uri-to-path; do [ ! -d "$modules/$m" ] || cp -a "$modules/$m" "$pkg/backend/node_modules/"; done
echo "$version" > "$pkg/node-version"; echo "$abi" > "$pkg/node-abi"

deploy() { # <sha letter> <package directory>
  local sha; sha=$(printf "$1%.0s" {1..40})
  tar -C "$2" -czf "$t/in/aegis-$sha.tar.gz" .
  (cd "$t/in" && sha256sum "aegis-$sha.tar.gz" > "aegis-$sha.tar.gz.sha256")
  PATH="$t/bin:$PATH" AEGIS_ROOT=$r AEGIS_HEALTH_TRIES=1 SYSTEM_NODE="$node" NODE_PREFIX="$t/lib" \
    bash "$repo/tools/ci/install-release.sh" deploy "$sha" "$t/in" >"$t/out" 2>&1
}
deploy a "$pkg" || { cat "$t/out"; exit 1; }
[ "$(readlink "$r/opt/aegis/node")" = "$node" ]
echo "ok   Node $version ABI $abi and the real native module pass the preflight"

cp "$r/etc/systemd/system/aegis.service" "$t/unit"
rejects() { # <name> <why, expected in the output> <command that breaks the copy in $p>
  local p=$t/bad; rm -rf "$p"; cp -a "$pkg" "$p"; (cd "$p" && eval "$3"); : > "$t/systemctl"
  if deploy b "$p"; then echo "FAIL accepted: $1"; exit 1; fi
  grep -q "$2" "$t/out" || { echo "FAIL $1: rejected for another reason"; cat "$t/out"; exit 1; }
  [ ! -s "$t/systemctl" ] && cmp -s "$t/unit" "$r/etc/systemd/system/aegis.service" &&
    [ "$(cat "$r/opt/aegis/current.sha")" = "$(printf 'a%.0s' {1..40})" ] && [ ! -e "$r/opt/aegis.previous" ] ||
    { echo "FAIL $1: something changed"; exit 1; }
  echo "ok   rejected before any change: $1"
}
rejects "package without its lockfile" "not supported" 'rm backend/package-lock.json'
rejects "Node major the lockfile does not declare" "not supported" 'echo v21.0.0 > node-version'
rejects "different modules ABI" "ABI differs" 'echo 1 > node-abi'
rejects "missing native module" "do not load" 'rm -rf backend/node_modules/better-sqlite3'
rejects "broken native binary" "do not load" 'find backend/node_modules/better-sqlite3 -name "*.node" -exec sh -c "echo broken > \"\$1\"" _ {} \;'
