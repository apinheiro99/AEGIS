#!/usr/bin/env bash
# A validation is reused only when the pipeline that produced it recorded this same Node.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
mkdir "$t/bin"; cd "$t"
printf '#!/bin/sh\necho v26.15.1\n' > bin/node
printf '#!/bin/sh\necho "$*" >> "%s/calls"\n[ -z "${FAIL:-}" ] || exit 22\nprintf "%%s\\n" "${PROOF:-v26.15.1}"\n' "$t" > bin/curl
chmod +x bin/*
export PATH="$t/bin:$PATH" CI_API_V4_URL=https://gitlab.invalid CI_PROJECT_ID=1 CI_JOB_TOKEN=x CI_PIPELINE_ID=9
reuse() { printf 'REUSE_VALIDATION=true\nREUSE_SOURCE_PIPELINE_ID=7\n' > ci-reuse.env; env "$@" bash "$repo/tools/ci/runtime-proof.sh" verify 2>/dev/null; }
reuse X=1; grep -qx REUSE_VALIDATION=true ci-reuse.env; grep -q '/node-runtime/7/' calls; echo "ok   same runtime reuses"
for case in PROOF=v26.0.0 FAIL=1; do reuse $case; grep -qx REUSE_VALIDATION=false ci-reuse.env; done
echo "ok   unknown or different runtime runs everything"
bash "$repo/tools/ci/runtime-proof.sh" record; grep -q -- '--upload-file.*/node-runtime/9/' calls; echo "ok   the pipeline records its runtime"
grep -q 'runtime-proof.sh verify' "$repo/.gitlab-ci.yml"; grep -q 'runtime-proof.sh record' "$repo/.gitlab-ci.yml"
[ "$(grep -c 'ci-plan/node-version' "$repo/.gitlab-ci.yml")" -ge 3 ]
cd "$repo"; node_real=$(PATH=${PATH#"$t/bin:"} command -v node)
"$node_real" --input-type=module -e '
import { childPipeline } from "./tools/ci/test-split.mjs";
const group = { job: {}, setup: (await import("./tools/ci/test-config.mjs")).default.groups.unit.setup };
const script = childPipeline({ default: {}, groups: { unit: group } }, { unit: 1 }, false)["Tests: unit"].script;
const guard = script.findIndex((l) => l.includes("ci-plan/node-version"));
process.exit(guard >= 0 && guard < script.findIndex((l) => l.includes("run unit")) ? 0 : 1);'
echo "ok   generated test jobs check the runtime before the tests"
