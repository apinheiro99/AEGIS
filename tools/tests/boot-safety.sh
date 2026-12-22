#!/bin/bash
set -euo pipefail

fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "PASS: $*"; }

systemctl is-enabled --quiet nonraid.service || fail 'nonraid.service is not enabled'
systemctl is-enabled --quiet aegis.service || fail 'aegis.service is not enabled'
systemctl is-enabled --quiet iscsid.service || fail 'iscsid.service is not enabled'
systemctl is-enabled --quiet open-iscsi.service || fail 'open-iscsi.service is not enabled'
pass 'required services are enabled'

unit=$(systemctl cat nonraid.service)
grep -q 'Wants=network-online.target iscsid.service open-iscsi.service' <<<"$unit" || fail 'NonRAID does not want iSCSI/network services'
grep -q 'After=network-online.target iscsid.service open-iscsi.service' <<<"$unit" || fail 'NonRAID is not ordered after iSCSI/network services'
grep -q 'ExecStart=/usr/local/sbin/nonraid-start-safe.sh' <<<"$unit" || fail 'safe-start override is not active'
pass 'NonRAID boot ordering and safe-start override are active'

open_timeout=$(systemctl show open-iscsi.service -p TimeoutStartUSec --value)
[ "$open_timeout" != "infinity" ] || fail 'open-iscsi.service has an infinite start timeout'
nonraid_timeout=$(systemctl show nonraid.service -p TimeoutStartUSec --value)
[ "$nonraid_timeout" != "infinity" ] || fail 'nonraid.service has an infinite start timeout'
pass "boot-critical storage services have finite start timeouts (iSCSI=$open_timeout, NonRAID=$nonraid_timeout)"


web=$(systemctl cat aegis.service)
grep -q 'After=network.target nonraid.service' <<<"$web" || fail 'AEGIS is not ordered after nonraid.service'
pass 'AEGIS starts after NonRAID without coupling service lifetime'

mapfile -t nodes < <(find /var/lib/iscsi/nodes -type f -name default -print)
[ "${#nodes[@]}" -gt 0 ] || fail 'no persisted iSCSI nodes found'
for node in "${nodes[@]}"; do
  grep -q '^node.startup = automatic$' "$node" || fail "$node is not automatic"
  grep -q '^node.session.timeo.replacement_timeout = 30$' "$node" || fail "$node replacement_timeout is not 30s"
done
pass "${#nodes[@]} iSCSI nodes are automatic with 30s replacement timeout"

# Dynamic safe-start must not contain the old six-disk hard-coded arrays.
if grep -Eq 'declare -a (SLOTS|DEVS|IDS|SIZES)|disk-[0-9]+gb|36589cfc' /usr/local/sbin/nonraid-start-safe.sh; then
  fail 'safe-start still contains hard-coded array members'
fi
map_count=$(wc -l < /etc/nonraid/start-safe-map.tsv)
[ "$map_count" -eq 6 ] || fail "expected 6 current safe-start mappings, got $map_count"
pass 'safe-start derives slots/IDs/sizes dynamically and current stable-device map has 6 members'

# Exercise the exact missing-storage branch without touching the live array. A
# deliberately empty map must fail open: return success, clear the stale marker,
# and leave the machine bootable with the array stopped.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp /usr/local/sbin/nonraid-start-safe.sh "$tmp/start.sh"
sed -i \
  -e "s#MAP=\${NONRAID_SAFE_MAP:-/etc/nonraid/start-safe-map.tsv}#MAP=$tmp/empty-map#" \
  -e 's/WAIT_SECONDS=${NONRAID_SAFE_WAIT_SECONDS:-60}/WAIT_SECONDS=1/' \
  -e "s#STATE_DIR=/var/lib/nonraid#STATE_DIR=$tmp#" \
  "$tmp/start.sh"
: > "$tmp/empty-map"
touch "$tmp/array.running"
# Do not execute the module-loading branch in this production-host simulation:
# source-check the fail-open logic through a synthetic status file instead.
cp /proc/nmdstat "$tmp/nmdstat"
sed -i "s#STAT=/proc/nmdstat#STAT=$tmp/nmdstat#" "$tmp/start.sh"
# Prevent the already-started fast path in the synthetic copy.
sed -i 's/mdState=STARTED/mdState=STOPPED/' "$tmp/nmdstat"
# Stub modprobe so the test cannot touch the live kernel module.
mkdir "$tmp/bin"
printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/modprobe"
chmod +x "$tmp/bin/modprobe"
set +e
PATH="$tmp/bin:$PATH" timeout 10 bash "$tmp/start.sh" >"$tmp/out" 2>"$tmp/err"
rc=$?
set -e
[ "$rc" -eq 0 ] || { cat "$tmp/err" >&2; fail "safe-start missing-map branch returned $rc"; }
[ ! -e "$tmp/array.running" ] || fail 'missing-map branch left stale running marker'
grep -q 'boot continues with array stopped' "$tmp/err" || fail 'missing-map branch did not report graceful fallback'
pass 'missing/stale device mapping fails open without blocking boot'

echo 'BOOT SAFETY: PASS'
