#!/usr/bin/env bash
set -euo pipefail

share_name=${1:?share name required}
share_root=${2:?share mount root required}
mount_timeout=${AEGIS_E2E_NFS_MOUNT_TIMEOUT:-30s}
[[ "$share_name" =~ ^[A-Za-z0-9_-]{1,32}$ ]] || { echo "invalid fixture share name" >&2; exit 1; }
[[ "$share_root" == /* && "$share_root" != *..* && "$share_root" != *[[:space:]]* ]] || { echo "invalid share mount root" >&2; exit 1; }
[[ "$mount_timeout" =~ ^[1-9][0-9]*[sm]$ ]] || { echo "invalid NFS mount timeout" >&2; exit 1; }

share_path="$share_root/$share_name"
mount_dir=$(mktemp -d /tmp/aegis-staging-nfs.XXXXXX)
cleanup() {
  if mountpoint -q "$mount_dir"; then
    umount "$mount_dir" || umount -fl "$mount_dir"
  fi
  rmdir "$mount_dir"
}
trap cleanup EXIT

# 4.2, as real clients negotiate: under 4.1 the client umask removes the inherited group write.
timeout --kill-after=5s "$mount_timeout" mount -t nfs4 -o vers=4.2,proto=tcp,soft,timeo=50,retrans=2 "127.0.0.1:$share_path" "$mount_dir"
probe="$mount_dir/nfs-probe.txt"
printf '%s\n' 'aegis-staging-nfs-roundtrip' > "$probe"
[[ $(cat "$probe") == 'aegis-staging-nfs-roundtrip' ]] || { echo "NFS read did not match written fixture" >&2; exit 1; }

expected_owner=$(id -u user)
expected_group=$(getent group users | cut -d: -f3)
actual_owner_group=$(stat -c '%u:%g' "$probe")
[[ "$actual_owner_group" == "$expected_owner:$expected_group" ]] || {
  echo "NFS fixture owner/group $actual_owner_group; expected $expected_owner:$expected_group" >&2
  exit 1
}

directory_acl=$(getfacl -cp "$share_path")
for entry in 'user:user:rwx' 'group:users:rwx' 'default:user:user:rwx' 'default:group:users:rwx'; do
  grep -Fxq "$entry" <<< "$directory_acl" || { echo "missing directory ACL entry: $entry" >&2; exit 1; }
done
# What matters is the effective access: stored entries depend on how the file was created, and the
# mask narrows them. -e prints "#effective:" for every masked entry.
# Read it on the server path: an NFSv4 mount exposes only mode bits, not the POSIX ACL.
file_acl=$(getfacl -cpe "$share_path/nfs-probe.txt")
for entry in 'user:user' 'group:users'; do
  grep -Eq "^$entry:[rwx-]{3}[[:space:]]+#effective:rw" <<< "$file_acl" || {
    printf 'file ACL does not grant %s read-write:\n%s\n' "$entry" "$file_acl" >&2
    exit 1
  }
done

printf 'NFS client round-trip passed; owner/group %s; directory ACL:\n%s\ninherited file ACL:\n%s\n' "$actual_owner_group" "$directory_acl" "$file_acl"
