#!/usr/bin/env bash
# Publishes the tested commit and its release tag to GitHub. The deploy key and the repository
# address come from a private checkout on the runner host; nothing secret is tracked here.
set -euo pipefail
private=${AEGIS_PRIVATE_PATH:-$HOME/aegis-prod/aegis-private}
key=$private/credentials/ssh/github/aegis_github_deploy
config=$private/config/github.env
tag=${RELEASE_TAG:?release tag required}
test -f "$key" || { echo "missing GitHub deploy key in the private checkout" >&2; exit 1; }
repository=$(sed -n 's/^AEGIS_GITHUB_REPOSITORY=//p' "$config")
test -n "$repository" || { echo "AEGIS_GITHUB_REPOSITORY not set in the private config" >&2; exit 1; }
git fetch --no-tags origin "refs/tags/$tag:refs/tags/$tag"
test "$(git rev-parse "refs/tags/$tag^{commit}")" = "$CI_COMMIT_SHA" || { echo "$tag is not the tested commit" >&2; exit 1; }
chmod 600 "$key"
export GIT_SSH_COMMAND="ssh -i '$key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
observed=$(git ls-remote "$repository" refs/heads/main | cut -f1)
git push --force-with-lease="refs/heads/main:$observed" "$repository" "$CI_COMMIT_SHA:refs/heads/main"
git push "$repository" "refs/tags/$tag:refs/tags/$tag"
echo "published $tag to GitHub"
