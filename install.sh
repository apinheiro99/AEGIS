#!/usr/bin/env bash
# One-command install on Debian or Ubuntu. Run as root from a clone: sudo ./install.sh
# Persistent data lives in /projects/aegis-private: reused when it exists, created when it does not.
set -euo pipefail
cd "$(dirname "$0")"
[ -n "${AEGIS_INSTALL_UNPRIVILEGED_TEST:-}" ] || [ "$(id -u)" = 0 ] || { echo "run as root: sudo ./install.sh" >&2; exit 1; }

bash tools/install-webui.sh --step install_system_packages
node=$(bash tools/node-runtime.sh)
PATH="$(dirname "$node"):$PATH"
export PATH
sha=$(git -c safe.directory="$PWD" rev-parse HEAD)
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
bash tools/ci/build-package.sh "$sha" "$out"
bash tools/ci/install-release.sh deploy "$sha" "$out"
