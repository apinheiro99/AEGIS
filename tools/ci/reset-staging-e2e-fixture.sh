#!/usr/bin/env bash
set -euo pipefail
[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "must run as root" >&2; exit 1; }
BASE=/opt/aegis
STATE=/projects/aegis-private/state
[[ -e "$BASE/current.sha" ]] || { echo "no staging installation" >&2; exit 1; }
# Validate all fixture disks before modifying storage.
for disk in /dev/sdb /dev/sdc /dev/sdd /dev/sde /dev/sdf /dev/sdg; do
  test -b "$disk" || { echo "missing fixture disk" >&2; exit 1; }
  test "$(lsblk -dn -o MODEL "$disk" | xargs)" = "Virtual disk" || { echo "refusing non-virtual fixture" >&2; exit 1; }
done
nmdctl -u unmount >/dev/null 2>&1 || true
nmdctl -u stop >/dev/null 2>&1 || true
modprobe -r nonraid >/dev/null 2>&1 || modprobe -r md_nonraid >/dev/null 2>&1 || true
# The superblock stays a link into /projects, so the E2E run writes the array through it.
HOST=/projects/aegis-private/host
mkdir -p "$HOST"
rm -f /nonraid.dat "$HOST/nonraid.dat"
ln -s "$HOST/nonraid.dat" /nonraid.dat
for disk in /dev/sdb /dev/sdc /dev/sdd /dev/sde /dev/sdf /dev/sdg; do
  test -b "$disk" || continue
  test "$(lsblk -dn -o MODEL "$disk" | xargs)" = "Virtual disk" || { echo "refusing non-virtual $disk" >&2; exit 1; }
  while read -r part; do test "$part" = "$disk" || wipefs -a "$part" >/dev/null; done < <(lsblk -lnpo NAME "$disk")
  wipefs -a "$disk" >/dev/null
done
# Loaded with the superblock, as in production; without it the array exists only in memory.
modprobe nonraid super=/nonraid.dat >/dev/null 2>&1 || modprobe md_nonraid super=/nonraid.dat
# A fresh application state for each run; the admin account (auth.json) stays.
systemctl stop aegis.service
find "$STATE/data" -mindepth 1 ! -name auth.json -delete
systemctl restart aegis.service
systemctl start smbd.service
systemctl is-active --quiet smbd.service
for _ in $(seq 1 30); do
  if "$BASE/node" -e "fetch(\"http://127.0.0.1:8080/api/health\").then(r=>r.json()).then(x=>process.exit(x.ok===true?0:1)).catch(()=>process.exit(1))"; then exit 0; fi
  sleep 1
done
echo "staging did not become healthy after E2E fixture reset" >&2
exit 1
