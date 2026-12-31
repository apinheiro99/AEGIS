#!/usr/bin/env bash
# Publishes a single-release snapshot. GitLab retains source history; GitHub does not.
# The deploy key and repository address come from protected CI/CD variables.
set -euo pipefail
[ -z "${CI_SERVER_TLS_CA_FILE:-}" ] || export GIT_SSL_CAINFO="$CI_SERVER_TLS_CA_FILE"
: "${GITHUB_SSH_KEY_B64:?}" "${GITHUB_REPOSITORY:?}"
tag=${RELEASE_TAG:?release tag required}
repository=$GITHUB_REPOSITORY
key=$(mktemp)
snapshot=$(mktemp -d)
trap 'rm -f "$key"; rm -rf "$snapshot"' EXIT

echo "$GITHUB_SSH_KEY_B64" | base64 -d > "$key"
git fetch --no-tags origin "refs/tags/$tag:refs/tags/$tag"
test "$(git rev-parse "refs/tags/$tag^{commit}")" = "$CI_COMMIT_SHA" || { echo "$tag is not the tested commit" >&2; exit 1; }

git archive "$CI_COMMIT_SHA" | tar -x -C "$snapshot"
git -C "$snapshot" init -q
git -C "$snapshot" add -A
author_name=$(git show -s --format=%an "$CI_COMMIT_SHA")
author_email=$(git show -s --format=%ae "$CI_COMMIT_SHA")
GIT_AUTHOR_NAME="$author_name" GIT_AUTHOR_EMAIL="$author_email" \
GIT_COMMITTER_NAME="$author_name" GIT_COMMITTER_EMAIL="$author_email" \
  git -C "$snapshot" commit -qm "AEGIS release $tag"
snapshot_sha=$(git -C "$snapshot" rev-parse HEAD)
git -C "$snapshot" tag "$tag" "$snapshot_sha"

chmod 600 "$key"
export GIT_SSH_COMMAND="ssh -i '$key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$(dirname "$0")/github-known-hosts -o GlobalKnownHostsFile=/dev/null"

# Replace GitHub main with a root commit containing only the tested tree.
git -C "$snapshot" push --force "$repository" "$snapshot_sha:refs/heads/main"

# Remove obsolete branches so no development history remains reachable from GitHub.
while IFS= read -r ref; do
  if [ -n "$ref" ] && [ "$ref" != refs/heads/main ]; then git push "$repository" ":$ref"; fi
done < <(git ls-remote --heads "$repository" | cut -f2)


# Remove every previous tag so GitHub exposes only the latest release.
while IFS= read -r ref; do
  [ -z "$ref" ] || git push "$repository" ":$ref"
done < <(git ls-remote --tags --refs "$repository" | awk '{print $2}')

git -C "$snapshot" push --force "$repository" "refs/tags/$tag:refs/tags/$tag"
echo "published latest snapshot $tag to GitHub"
