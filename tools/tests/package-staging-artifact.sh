#!/usr/bin/env bash
set -euo pipefail
ROOT=$(mktemp -d); trap "rm -rf \"$ROOT\"" EXIT
mkdir -p "$ROOT/repo"/{dist,packages/backend/dist,packages/backend/node_modules,packages/shared/dist}
mkdir -p "$ROOT/repo/tools/systemd" "$ROOT/repo/tools/config" "$ROOT/repo/tools/ci"; touch "$ROOT/repo/tools/install-webui.sh" "$ROOT/repo/tools/node-runtime.sh" "$ROOT/repo/tools/ci/install-release.sh"
mkdir -p "$ROOT/repo/packages/backend/node_modules/better-sqlite3"
printf '#!/bin/sh\ncase "$*" in -e*) [ -d "$3" ] ;; *modules*) echo 147 ;; *) echo "${FAKE_VERSION:-v26.1.0}" ;; esac\n' > "$ROOT/node"; chmod +x "$ROOT/node"
printf frontend > "$ROOT/repo/dist/index.html"
printf backend > "$ROOT/repo/packages/backend/dist/index.js"
printf shared > "$ROOT/repo/packages/shared/dist/index.js"
printf 'Apache License, Version 2.0 fixture\n' > "$ROOT/repo/LICENSE"
printf secret > "$ROOT/repo/.env"
for f in packages/backend/package.json packages/backend/package-lock.json packages/shared/package.json; do mkdir -p "$ROOT/repo/$(dirname "$f")"; printf "{}" > "$ROOT/repo/$f"; done
printf '{"node_modules/better-sqlite3": {\n "engines": {\n  "node": "26.x"\n }\n}}\n' > "$ROOT/repo/packages/backend/package-lock.json"
(cd "$ROOT/repo" && AEGIS_NODE_BIN="$ROOT/node" "$OLDPWD/tools/ci/package-staging-artifact.sh" deadbeef "$ROOT/out")
test -f "$ROOT/out/aegis-deadbeef.tar.gz"
test -f "$ROOT/out/aegis-deadbeef.manifest.json"
test -f "$ROOT/out/aegis-deadbeef.tar.gz.sha256"
grep -q "\"commit_sha\": \"deadbeef\"" "$ROOT/out/aegis-deadbeef.manifest.json"
(cd "$ROOT/out" && sha256sum -c aegis-deadbeef.tar.gz.sha256)
listing="$(tar -tzf "$ROOT/out/aegis-deadbeef.tar.gz")"
grep -q "^frontend-dist/index.html$" <<<"$listing"
grep -q "^backend/dist/index.js$" <<<"$listing"
grep -q "^LICENSE$" <<<"$listing"
grep -q "^node-version$" <<<"$listing"
! grep -q "^runtime/" <<<"$listing" || exit 1
! grep -Eq "^(share-server|public-share-dist)(/|$)" <<<"$listing" || exit 1
! grep -Eq "(^|/)\\.env($|/)" <<<"$listing" || exit 1
cp "$ROOT/out/aegis-deadbeef.tar.gz" "$ROOT/out/tampered.tar.gz"; printf x >> "$ROOT/out/tampered.tar.gz"
! echo "$(cut -d" " -f1 "$ROOT/out/aegis-deadbeef.tar.gz.sha256")  tampered.tar.gz" | (cd "$ROOT/out" && sha256sum -c - >/dev/null 2>&1) || exit 1
[ "$(tar -xzOf "$ROOT/out/aegis-deadbeef.tar.gz" node-version)" = v26.1.0 ]
[ "$(tar -xzOf "$ROOT/out/aegis-deadbeef.tar.gz" node-abi)" = 147 ]
grep -q "^tools/node-runtime.sh$" <<<"$listing"
grep -q "^tools/ci/install-release.sh$" <<<"$listing"
! (cd "$ROOT/repo" && FAKE_VERSION=v20.19.2 AEGIS_NODE_BIN="$ROOT/node" "$OLDPWD/tools/ci/package-staging-artifact.sh" old "$ROOT/out2" >/dev/null 2>&1) || exit 1
rmdir "$ROOT/repo/packages/backend/node_modules/better-sqlite3"
! (cd "$ROOT/repo" && AEGIS_NODE_BIN="$ROOT/node" "$OLDPWD/tools/ci/package-staging-artifact.sh" nosql "$ROOT/out3" >/dev/null 2>&1) || exit 1
echo PASS
