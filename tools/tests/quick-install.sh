#!/usr/bin/env bash
# install.sh prepares the host, builds the package and hands it to the one installer, in that order.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
mkdir -p "$t/tools/ci" "$t/bin"
cp "$repo/install.sh" "$t/"
for f in tools/install-webui.sh tools/ci/build-package.sh tools/ci/install-release.sh; do
  printf 'echo "%s $*" >> "%s/calls"\n' "$(basename "$f")" "$t" > "$t/$f"
done
printf '#!/bin/sh\necho abc\n' > "$t/bin/git"; chmod +x "$t/bin/git"
printf 'echo "node-runtime.sh" >> "%s/calls"; echo "%s/rt/node"\n' "$t" "$t" > "$t/tools/node-runtime.sh"
printf 'echo "$PATH" > "%s/path"; echo "build-package.sh" >> "%s/calls"\n' "$t" "$t" > "$t/tools/ci/build-package.sh"
PATH="$t/bin:$PATH" AEGIS_INSTALL_UNPRIVILEGED_TEST=1 bash "$t/install.sh"
[ "$(cut -d' ' -f1 "$t/calls" | tr '\n' ' ')" = "install-webui.sh node-runtime.sh build-package.sh install-release.sh " ]
case "$(cat "$t/path")" in "$t/rt:"*) ;; *) echo "build does not use the selected Node"; exit 1 ;; esac
grep -q '^install-release.sh deploy abc ' "$t/calls"
echo PASS
