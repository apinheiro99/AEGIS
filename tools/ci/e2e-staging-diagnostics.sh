#!/usr/bin/env bash
# Read-only evidence from the staging host when the E2E fails; runs as root over SSH.
set +e
show() { echo "=== $* ==="; "$@" 2>&1 | tail -n 60; }
show systemctl status smbd.service nmbd.service --no-pager
show ss -ltnp
show testparm -s
show cat /etc/samba/smb.conf
show journalctl -u smbd.service -n 60 --no-pager
show sh -c 'tail -n 30 /var/log/samba/log.smbd /var/log/samba/log.127.0.0.1'
show sh -c 'ls -l /sbin/mount.nfs* /usr/sbin/mount.nfs*'
show dpkg-query -W -f='${Package} ${Version} ${Status}\n' nfs-common nfs-kernel-server
show exportfs -v
show sh -c 'dmesg | grep -i nfs'
