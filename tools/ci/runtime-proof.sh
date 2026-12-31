#!/usr/bin/env bash
#   runtime-proof.sh record   publishes the Node this pipeline validates with
#   runtime-proof.sh verify   turns the reuse off unless the source pipeline validated with this same Node
set -euo pipefail
ca=()
[ -z "${CI_SERVER_TLS_CA_FILE:-}" ] || ca=(--cacert "$CI_SERVER_TLS_CA_FILE")
api() {
  local id=$1
  shift
  curl -q --fail --silent --show-error --max-time 30 "${ca[@]}" --header "JOB-TOKEN: ${CI_JOB_TOKEN:?}" "$@" \
    "${CI_API_V4_URL:?}/projects/${CI_PROJECT_ID:?}/packages/generic/node-runtime/$id/node-version"
}
case ${1:-} in
  record)
    file=$(mktemp)
    node -v > "$file"
    api "${CI_PIPELINE_ID:?}" --upload-file "$file" >/dev/null
    rm -f "$file"
    ;;
  verify)
    grep -qx REUSE_VALIDATION=true ci-reuse.env 2>/dev/null || exit 0
    source_id=$(sed -n 's/^REUSE_SOURCE_PIPELINE_ID=//p' ci-reuse.env)
    if ! proven=$(api "$source_id") || [ "$proven" != "$(node -v)" ]; then
      echo "Full validation required: pipeline $source_id did not prove Node $(node -v)" >&2
      echo REUSE_VALIDATION=false > ci-reuse.env
    fi
    ;;
  *)
    echo "usage: runtime-proof.sh record|verify" >&2
    exit 2
    ;;
esac
