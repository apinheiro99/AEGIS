#!/usr/bin/env bash
# Builds the installable package: the one build used by the pipeline and by install.sh.
#   build-package.sh <commit sha> <output directory>
set -euo pipefail
SHA=${1:?commit SHA required}; OUT=${2:?output directory required}
cd "$(dirname "$0")/../.."
export npm_config_cache="${npm_config_cache:-$PWD/.npm}"
ci() { npm --prefix "$1" ci --prefer-offline --no-audit --no-fund; }
[ -d node_modules ] || ci .
ci packages/shared; npm --prefix packages/shared run build
ci packages/backend; npm --prefix packages/backend run build; npm --prefix packages/backend prune --omit=dev
npm run build
tools/ci/package-staging-artifact.sh "$SHA" "$OUT"
