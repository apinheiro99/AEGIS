#!/usr/bin/env bash
set -euo pipefail
ROOT=$(mktemp -d); trap "rm -rf \"$ROOT\"" EXIT
mkdir -p "$ROOT/repo"/{dist,backend/dist,backend/node_modules,packages/shared/dist,cli/dist,share-server/dist,share-server/node_modules,public-share/dist}
printf frontend > "$ROOT/repo/dist/index.html"
printf backend > "$ROOT/repo/backend/dist/index.js"
printf shared > "$ROOT/repo/packages/shared/dist/index.js"
printf cli > "$ROOT/repo/cli/dist/index.js"
printf share > "$ROOT/repo/share-server/dist/index.js"
printf public > "$ROOT/repo/public-share/dist/index.html"
printf secret > "$ROOT/repo/.env"
for f in backend/package.json backend/package-lock.json packages/shared/package.json cli/package.json cli/package-lock.json share-server/package.json share-server/package-lock.json; do mkdir -p "$ROOT/repo/$(dirname "$f")"; printf "{}" > "$ROOT/repo/$f"; done
(cd "$ROOT/repo" && AEGIS_NODE_BIN=/bin/true "$OLDPWD/tools/ci/package-staging-artifact.sh" deadbeef "$ROOT/out")
test -f "$ROOT/out/aegis-deadbeef.tar.gz"
test -f "$ROOT/out/aegis-deadbeef.manifest.json"
test -f "$ROOT/out/aegis-deadbeef.tar.gz.sha256"
grep -q "\"commit_sha\": \"deadbeef\"" "$ROOT/out/aegis-deadbeef.manifest.json"
(cd "$ROOT/out" && sha256sum -c aegis-deadbeef.tar.gz.sha256)
tar -tzf "$ROOT/out/aegis-deadbeef.tar.gz" | grep -q "^frontend-dist/index.html$"
tar -tzf "$ROOT/out/aegis-deadbeef.tar.gz" | grep -q "^backend/dist/index.js$"
tar -tzf "$ROOT/out/aegis-deadbeef.tar.gz" | grep -q "^runtime/node$"
! tar -tzf "$ROOT/out/aegis-deadbeef.tar.gz" | grep -Eq "(^|/)\\.env($|/)"
cp "$ROOT/out/aegis-deadbeef.tar.gz" "$ROOT/out/tampered.tar.gz"; printf x >> "$ROOT/out/tampered.tar.gz"
! echo "$(cut -d" " -f1 "$ROOT/out/aegis-deadbeef.tar.gz.sha256")  tampered.tar.gz" | (cd "$ROOT/out" && sha256sum -c - >/dev/null 2>&1)
echo PASS
