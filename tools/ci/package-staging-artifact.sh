#!/usr/bin/env bash
set -euo pipefail
SHA=${1:?commit SHA required}
OUT=${2:-artifacts}
NAME="aegis-${SHA}"
STAGE=$(mktemp -d); trap "rm -rf \"$STAGE\"" EXIT
mkdir -p "$OUT" "$STAGE/runtime" "$STAGE/frontend-dist" "$STAGE/backend" "$STAGE/shared" "$STAGE/cli" "$STAGE/share-server" "$STAGE/public-share-dist" "$STAGE/tools"
for d in dist packages/backend/dist packages/backend/node_modules packages/shared/dist packages/cli/dist packages/share-server/dist packages/share-server/node_modules packages/public-share/dist; do test -d "$d" || { echo "missing build output: $d" >&2; exit 1; }; done
cp -a dist/. "$STAGE/frontend-dist/"
cp -a packages/backend/dist packages/backend/node_modules "$STAGE/backend/"; cp packages/backend/package.json packages/backend/package-lock.json "$STAGE/backend/"
cp -a packages/shared/dist "$STAGE/shared/"; cp packages/shared/package.json "$STAGE/shared/"
cp -a packages/cli/dist "$STAGE/cli/"; cp packages/cli/package.json packages/cli/package-lock.json "$STAGE/cli/"
cp -a packages/share-server/dist packages/share-server/node_modules "$STAGE/share-server/"; cp packages/share-server/package.json packages/share-server/package-lock.json "$STAGE/share-server/"
cp -a packages/public-share/dist/. "$STAGE/public-share-dist/"
cp -a tools/install-webui.sh tools/systemd tools/config "$STAGE/tools/"
NODE_BIN=${AEGIS_NODE_BIN:-$(command -v node)}
test -x "$NODE_BIN" || { echo "node runtime not found" >&2; exit 1; }
cp "$NODE_BIN" "$STAGE/runtime/node"
chmod +x "$STAGE/runtime/node"
TAR="$OUT/$NAME.tar.gz"; MAN="$OUT/$NAME.manifest.json"; SUM="$OUT/$NAME.tar.gz.sha256"
tar -C "$STAGE" -czf "$TAR" runtime frontend-dist backend shared cli share-server public-share-dist tools
HASH=$(sha256sum "$TAR" | cut -d" " -f1)
printf "{\n  \"commit_sha\": \"%s\",\n  \"artifact\": \"%s.tar.gz\",\n  \"sha256\": \"%s\"\n}\n" "$SHA" "$NAME" "$HASH" > "$MAN"
printf "%s  %s.tar.gz\n" "$HASH" "$NAME" > "$SUM"
(cd "$OUT" && sha256sum -c "$NAME.tar.gz.sha256")
