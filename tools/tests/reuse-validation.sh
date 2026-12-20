#!/usr/bin/env bash
# Contract tests for tools/ci/reuse-validation.sh (real git repos, fake curl).
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/ci/reuse-validation.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid

mkdir "$tmp/bin"
cat > "$tmp/bin/curl" <<'FAKE'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$FAKE_ARGS"
[ "${FAKE_FAIL:-0}" = 0 ] || exit 22
printf '%s' "$FAKE_JSON"
FAKE
chmod +x "$tmp/bin/curl"
export PATH="$tmp/bin:$PATH" FAKE_ARGS="$tmp/args"

repo="$tmp/origin"
git init -q -b main "$repo"; cd "$repo"
git config uploadpack.allowAnySHA1InWant true
echo base > f; git add f; git commit -qm base
base=$(git rev-parse HEAD)
git checkout -qb feature; echo change > f; git commit -qam change
source_sha=$(git rev-parse HEAD)
git checkout -q main; git merge -q --no-ff feature -m merge
merge=$(git rev-parse HEAD)
# diverged main: merge tree differs from the source tree
git checkout -qb diverged "$base"; echo other > g; git add g; git commit -qm other
diverged_base=$(git rev-parse HEAD)
git merge -q --no-ff feature -m merge2
mismatch=$(git rev-parse HEAD)
git checkout -q main

ok_json() { printf '[{"id":%s,"sha":"%s","ref":"%s","status":"%s","source":"%s"}]' "${1:-7}" "$source_sha" "${2:-feature}" "${3:-success}" "${4:-push}"; }

export CI_PIPELINE_SOURCE=push CI_COMMIT_BRANCH=main CI_COMMIT_SHA="$merge" CI_COMMIT_BEFORE_SHA="$base"
export CI_API_V4_URL=https://gitlab.invalid/api/v4 CI_PROJECT_ID=1 CI_JOB_TOKEN=fake-token
unset CI_SERVER_TLS_CA_FILE
FAKE_JSON=$(ok_json); export FAKE_JSON

failures=0
# check <name> <expected exit: 0 reuse | 1 full> [VAR=value...]
check() {
  local name=$1 want=$2 got=0; shift 2
  rm -f "$FAKE_ARGS"
  env "$@" bash "$script" >"$tmp/out" 2>&1 || got=$?
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name (want $want got $got)"; sed 's/^/     /' "$tmp/out"; failures=$((failures+1)); fi
}
assert() { local name=$1; shift; if "$@"; then echo "ok   $name"; else echo "FAIL $name"; failures=$((failures+1)); fi; }

check "identical tree with green push pipeline reuses" 0
assert "env file records source pipeline" grep -qx REUSE_SOURCE_PIPELINE_ID=7 ci-reuse.env
assert "never insecure" bash -c '! grep -qxE -- "-k|--insecure" "$0"' "$FAKE_ARGS"
echo ca > "$tmp/ca.pem"
check "private CA accepted" 0 CI_SERVER_TLS_CA_FILE="$tmp/ca.pem"
assert "private CA passed to curl" grep -qxF "$tmp/ca.pem" "$FAKE_ARGS"
check "unreadable CA" 1 CI_SERVER_TLS_CA_FILE="$tmp/absent.pem"
check "not a push" 1 CI_PIPELINE_SOURCE=web
assert "stale env file removed" test ! -e ci-reuse.env
check "not main" 1 CI_COMMIT_BRANCH=feature
check "not a merge commit" 1 CI_COMMIT_SHA="$source_sha"
check "unknown commit" 1 CI_COMMIT_SHA=0000000000000000000000000000000000000000
check "first parent is not previous main" 1 CI_COMMIT_BEFORE_SHA="$source_sha"
check "tree mismatch" 1 CI_COMMIT_SHA="$mismatch" CI_COMMIT_BEFORE_SHA="$diverged_base"
check "API failure" 1 FAKE_FAIL=1
check "missing token" 1 CI_JOB_TOKEN=
check "invalid JSON" 1 FAKE_JSON='<html>'
check "error object" 1 FAKE_JSON='{"message":"401"}'
check "no pipeline" 1 FAKE_JSON='[]'
check "only main evidence" 1 FAKE_JSON="$(ok_json 7 main)"
check "failed pipeline" 1 FAKE_JSON="$(ok_json 7 feature failed)"
check "not a push pipeline" 1 FAKE_JSON="$(ok_json 7 feature success web)"
check "other sha" 1 FAKE_JSON="$(ok_json | sed "s/$source_sha/$base/")"
newer="$(ok_json 9 feature failed)"; older="$(ok_json 7)"
check "newer failure beats older success" 1 FAKE_JSON="${older%]},${newer#[}"

git clone -q --depth=1 "file://$repo" "$tmp/shallow"; cd "$tmp/shallow"
check "shallow clone fetches source parent" 0
git clone -q --depth=1 "file://$repo" "$tmp/offline"; cd "$tmp/offline"
git remote set-url origin "file://$tmp/nowhere"
check "source parent unfetchable" 1

[ "$failures" = 0 ] || { echo "$failures failure(s)"; exit 1; }
echo "all tests passed"
