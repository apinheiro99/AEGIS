#!/usr/bin/env bash
set -euo pipefail
SHA=${1:?commit SHA required}
OUT=${2:-artifacts}
NAME="aegis-${SHA}"
STAGE=$(mktemp -d); trap "rm -rf \"$STAGE\"" EXIT
mkdir -p "$OUT" "$STAGE/frontend-dist" "$STAGE/backend" "$STAGE/shared" "$STAGE/tools/ci"
for d in dist packages/backend/dist packages/backend/node_modules packages/shared/dist; do test -d "$d" || { echo "missing build output: $d" >&2; exit 1; }; done
cp -a dist/. "$STAGE/frontend-dist/"
cp -a packages/backend/dist packages/backend/node_modules "$STAGE/backend/"; cp packages/backend/package.json packages/backend/package-lock.json "$STAGE/backend/"
cp -a packages/shared/dist "$STAGE/shared/"; cp packages/shared/package.json "$STAGE/shared/"
cp -a tools/install-webui.sh tools/node-runtime.sh tools/systemd tools/config "$STAGE/tools/"
cp tools/ci/install-release.sh "$STAGE/tools/ci/install-release.sh"
cp LICENSE "$STAGE/LICENSE"
NODE_BIN=${AEGIS_NODE_BIN:-$(command -v node)}
test -x "$NODE_BIN" || { echo "node runtime not found" >&2; exit 1; }
"$NODE_BIN" -v > "$STAGE/node-version"
AEGIS_MANIFEST=packages/backend/package-lock.json bash "$(cd "$(dirname "$0")/.." && pwd)/node-runtime.sh" --check "$(cat "$STAGE/node-version")"
"$NODE_BIN" -p process.versions.modules > "$STAGE/node-abi"
"$NODE_BIN" -e 'new (require(process.argv[1]))(":memory:").close()' "$STAGE/backend/node_modules/better-sqlite3" ||
  { echo "native modules do not load with this Node" >&2; exit 1; }
TAR="$OUT/$NAME.tar.gz"; MAN="$OUT/$NAME.manifest.json"; SUM="$OUT/$NAME.tar.gz.sha256"
tar -C "$STAGE" -czf "$TAR" LICENSE node-version node-abi frontend-dist backend shared tools
HASH=$(sha256sum "$TAR" | cut -d" " -f1)
printf "{\n  \"commit_sha\": \"%s\",\n  \"artifact\": \"%s.tar.gz\",\n  \"sha256\": \"%s\"\n}\n" "$SHA" "$NAME" "$HASH" > "$MAN"
printf "%s  %s.tar.gz\n" "$HASH" "$NAME" > "$SUM"
(cd "$OUT" && sha256sum -c "$NAME.tar.gz.sha256")
