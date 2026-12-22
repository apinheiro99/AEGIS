#!/usr/bin/env bash
# The CI runner pushes the package and the installer to staging over SSH; the installer does the rest.
set -euo pipefail
SHA=${1:?commit SHA required}; DIR=${2:?artifact directory required}; HOST=${AEGIS_STAGING_HOST:?}; USER=${DEPLOY_USER:?}; KEY=${AEGIS_DEPLOY_KEY_FILE:?}
NAME="aegis-$SHA"; here=$(dirname "$0")
files=("$DIR/$NAME.tar.gz" "$DIR/$NAME.tar.gz.sha256" "$DIR/$NAME.manifest.json" "$here/install-staging.sh" "$here/reset-staging-e2e-fixture.sh")
for f in "${files[@]}"; do test -f "$f" || { echo "missing file: $f" >&2; exit 1; }; done
ssh_opts=(-i "$KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes)
ssh "${ssh_opts[@]}" "$USER@$HOST" 'rm -rf ~/aegis-deploy/incoming && mkdir -p ~/aegis-deploy/incoming'
scp "${ssh_opts[@]}" "${files[@]}" "$USER@$HOST:aegis-deploy/incoming/"
ssh "${ssh_opts[@]}" "$USER@$HOST" "sudo -n bash aegis-deploy/incoming/install-staging.sh $SHA \"\$HOME/aegis-deploy/incoming\""
