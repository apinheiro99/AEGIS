#!/usr/bin/env bash
# The CI runner pushes the already built package to production over SSH; production runs no runner and fetches nothing.
set -euo pipefail
SHA=${1:?commit SHA required}; DIR=${2:?artifact directory required}
: "${AEGIS_PROD_HOST:?}" "${AEGIS_PROD_USER:?}" "${AEGIS_PROD_SSH_KEY_B64:?}" "${AEGIS_PROD_KNOWN_HOSTS:?}"
key=$(mktemp); trap 'rm -f "$key"' EXIT
echo "$AEGIS_PROD_SSH_KEY_B64" | base64 -d > "$key"; chmod 600 "$key"
opts=(-i "$key" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$AEGIS_PROD_KNOWN_HOSTS")
to="$AEGIS_PROD_USER@$AEGIS_PROD_HOST"
ssh "${opts[@]}" "$to" 'rm -rf ~/aegis-deploy/incoming && mkdir -p ~/aegis-deploy/incoming'
scp "${opts[@]}" "$DIR/aegis-$SHA.tar.gz" "$DIR/aegis-$SHA.tar.gz.sha256" "$to:aegis-deploy/incoming/"
ssh "${opts[@]}" "$to" "sudo -n /usr/local/sbin/aegis-install-release $SHA"
