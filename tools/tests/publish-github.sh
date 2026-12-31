#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
source_repo="$tmp/source.git"
github_repo="$tmp/github.git"
work="$tmp/work"
old="$tmp/old"
old_tag=v2026.12.000001
release_tag=v2026.12.000002

git init --bare -q "$source_repo"
git clone -q "$source_repo" "$work"
git -C "$work" config user.name Test
git -C "$work" config user.email test@example.invalid
git -C "$work" checkout -q -b main
printf 'previous release\n' > "$work/release.txt"
git -C "$work" add release.txt
git -C "$work" commit -qm previous
git -C "$work" tag "$old_tag"
printf 'current release\n' > "$work/release.txt"
git -C "$work" commit -qam current
git -C "$work" tag "$release_tag"
git -C "$work" push -q origin main --tags
sha=$(git -C "$work" rev-parse HEAD)

git init --bare -q "$github_repo"
git clone -q "$github_repo" "$old"
git -C "$old" config user.name Test
git -C "$old" config user.email test@example.invalid
git -C "$old" checkout -q -b main
printf 'old snapshot\n' > "$old/old.txt"
git -C "$old" add old.txt
git -C "$old" commit -qm 'old public snapshot'
git -C "$old" tag "$old_tag"
git -C "$old" push -q origin main --tags
git -C "$old" branch staging
git -C "$old" push -q origin staging

export GITHUB_SSH_KEY_B64=$(printf test-key | base64 -w0)
export GITHUB_REPOSITORY="$github_repo" RELEASE_TAG="$release_tag" CI_COMMIT_SHA="$sha"
(cd "$work" && bash "$here/tools/ci/publish-github.sh")

expected_tree=$(git -C "$work" rev-parse "$sha^{tree}")
actual_tree=$(git --git-dir="$github_repo" rev-parse 'refs/heads/main^{tree}')
[ "$actual_tree" = "$expected_tree" ] || { echo 'GitHub main does not contain the tested release tree' >&2; exit 1; }
[ "$(git --git-dir="$github_repo" rev-list --count refs/heads/main)" = 1 ] || { echo 'GitHub main retains prior history' >&2; exit 1; }
heads=$(git --git-dir="$github_repo" for-each-ref --format='%(refname:strip=2)' refs/heads | sort)
[ "$heads" = main ] || { echo "GitHub branches are not limited to main: $heads" >&2; exit 1; }
tags=$(git --git-dir="$github_repo" for-each-ref --format='%(refname:strip=2)' refs/tags | sort)
[ "$tags" = "$release_tag" ] || { echo "GitHub tags are not limited to the current release: $tags" >&2; exit 1; }
echo 'ok   GitHub contains only the latest main snapshot and release tag'
