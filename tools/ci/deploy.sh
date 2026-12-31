#!/usr/bin/env bash
# The CI runner pushes the already built package over SSH; servers run no runner and fetch nothing.
#   deploy.sh <staging|production> deploy <sha> <artifact directory> [release]
#   deploy.sh production rollback
set -euo pipefail
TARGET=${1:?staging or production}; ACTION=${2:?deploy or rollback}
case $TARGET in
  staging) HOST=${AEGIS_STAGING_HOST:?}; KNOWN=${AEGIS_STAGING_KNOWN_HOSTS:?}; ENVS="AEGIS_HTTP_PORT=8080" ;;
  production) HOST=${AEGIS_PROD_HOST:?}; KNOWN=${AEGIS_PROD_KNOWN_HOSTS:?}; ENVS="" ;;
  *) echo "unknown target: $TARGET" >&2; exit 1 ;;
esac
: "${DEPLOY_USER:?}" "${DEPLOY_SSH_KEY_B64:?}"
here=$(dirname "$0")
key=$(mktemp); trap 'rm -f "$key"' EXIT
echo "$DEPLOY_SSH_KEY_B64" | base64 -d > "$key"; chmod 600 "$key"
opts=(-i "$key" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$KNOWN")
to="$DEPLOY_USER@$HOST"
run() { ssh "${opts[@]}" "$to" "$@"; }

run 'rm -rf ~/aegis-deploy && mkdir -p ~/aegis-deploy'
files=("$here/install-release.sh")
if [ "$ACTION" = deploy ]; then
  SHA=${3:?commit SHA required}; DIR=${4:?artifact directory required}; RELEASE=${5:-}
  [[ -z $RELEASE || $RELEASE =~ ^v[0-9]{4}\.[0-9]{2}\.[0-9]{6}$ ]] || { echo "invalid release: $RELEASE" >&2; exit 1; }
  files+=("$DIR/aegis-$SHA.tar.gz" "$DIR/aegis-$SHA.tar.gz.sha256")
  [ "$TARGET" != staging ] || files+=("$here/reset-staging-e2e-fixture.sh" "$here/staging-admin.sh")
fi
scp "${opts[@]}" "${files[@]}" "$to:aegis-deploy/"
if [ "$ACTION" = deploy ]; then
  run "sudo -n env $ENVS bash aegis-deploy/install-release.sh deploy $SHA \"\$HOME/aegis-deploy\" $RELEASE"
  [ "$TARGET" != staging ] || run "sudo -n bash aegis-deploy/staging-admin.sh aegis-deploy"
else
  run "sudo -n bash aegis-deploy/install-release.sh rollback"
fi
run 'rm -rf ~/aegis-deploy'
