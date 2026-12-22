---
title: "Production requirements"
version: 1.0.0
updated: "2026-12-22"
status: active
doc_type: reference
domain: delivery
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Production requirements

## Platform
AEGIS targets a dedicated Debian 13 host. The NonRAID engine requires matching kernel headers, DKMS, the `md_nonraid`/`nonraid6_pq` modules, and `nmdctl`. The installer pins the supported kernel minor line and builds the driver through DKMS.

## Runtime dependencies
`tools/install-webui.sh` is the executable authority for installation. The current dependency set includes `rsync`, `openssl`, GPG, DKMS/build tools, SMART/drive utilities, XFS/Btrfs/ext filesystem tools, partitioning and ACL tools, Apprise, `fd-find`, Docker, LXC, bridge utilities, Avahi, Samba, NFS, mergerFS 2.42.0+, Tailscale, Cloudflare Tunnel, rclone, Node.js and npm.

AEGIS deliberately installs mergerFS from an upstream release when the Debian package is below the supported floor. Tailscale and Cloudflare use their vendor repositories; rclone uses its official installer. Optional services are installed but remain disabled until their AEGIS feature is enabled.

## Runtime layout
- Application: `/opt/aegis`
- Persistent state: `/var/lib/aegis`
- Runtime socket directory: `/run/aegis`
- Administrative service: `aegis.service` (root, because it orchestrates host storage and system services)
- Public share service: `aegis-share-server.service` under the unprivileged `aegis-share` account
- Public share RPC: `/run/aegis/share-rpc.sock`

The administrative backend serves the built frontend directly. A separate reverse proxy is optional rather than required. Public share traffic is exposed only through the configured Cloudflare Tunnel path.

## Installation and updates
The installer is idempotent for normal re-execution and builds/stages the application and supporting services. Release deployment uses immutable CI artifacts and preserves persistent state independently of the application tree. Legacy NonRAID WebUI state is copied into AEGIS state during the migration path and is not deleted by that migration.

## Operational constraints
AEGIS performs destructive storage operations and must be validated on disposable devices before production promotion. Production data requires independent backups. Kernel/driver, block-device, filesystem, Samba/NFS, Docker/LXC and public-sharing behavior remain dependent on the actual host environment.

## Sources
`tools/install-webui.sh`, `tools/systemd/aegis.service`, `tools/systemd/aegis-share-server.service`, `tools/ci/aegis-install-release.sh`, [[Operations_and_Recovery|Operations and Recovery]], [[CI_CD_Pipeline|CI/CD Pipeline]].

## Version history
| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-22 | Consolidated and updated the obsolete root `REQUIREMENTS.md` into the public AEGIS Knowledge Base. |
