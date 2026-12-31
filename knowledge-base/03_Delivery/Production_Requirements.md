---
title: "Production requirements"
version: 1.4.0
updated: "2026-12-29"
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
AEGIS targets a dedicated Debian 13 host. The NonRAID engine requires matching kernel headers, DKMS, the `md_nonraid`/`nonraid6_pq` modules, and `nmdctl`. The installer holds the kernel minor line the driver supports and builds the driver through DKMS.

## Runtime dependencies
`tools/install-webui.sh` is the executable authority for installation. The dependency set includes `openssl` (installer secret generation), DKMS/build tools (`build-essential`, kernel headers), SMART/drive utilities (`smartmontools`, `hdparm`, `hd-idle`), XFS/ext filesystem tools (`xfsprogs`, `e2fsprogs`), partitioning and ACL tools (`parted`, `acl`), Samba, NFS, mergerFS 2.42.0+, `curl`, `git`, `xz`, Node.js and npm.

### Node.js
`tools/node-runtime.sh` chooses and installs Node:
- newest release supported by the dependencies (only the majors `better-sqlite3` declares; without a readable lockfile nothing is accepted);
- a compatible system Node is used as it is; APT is used only when the host has no `/usr/bin/node`, so a runtime a release depends on is never replaced; otherwise the official build with its checksum verified, under `/usr/local/lib/nodejs/`;
- files owned by system packages and existing managed runtimes are never overwritten;
- a release package records the exact version and modules ABI it was built with (`node-version`, `node-abi`), and deployment uses that version only;
- services start `/opt/aegis/node`, a link to the runtime of the active release, so rollback needs no network.

AEGIS deliberately installs mergerFS from an upstream release when the Debian package is below the supported floor.

## Runtime layout
- Application: `/opt/aegis`
- Persistent state: `/projects/aegis-private/state`
- Administrative service: `aegis.service` (root, because it orchestrates host storage and system services)

The administrative backend serves the built frontend directly. A separate reverse proxy is optional rather than required. Native SMB/NFS sharing remains managed through the Linux services and their configuration.

## Installation and updates
The installer is idempotent for normal re-execution and builds/stages the application and supporting services. Release deployment checks the package runtime, ABI and SQLite load before changing anything. Deploy and rollback put back the previous release, units, port and running services when any step fails; if that also fails, every copy is kept and named, and the next run refuses until `/opt/aegis.older` or `/opt/aegis.swap` is sorted out by hand. An update keeps the HTTP port unless `AEGIS_HTTP_PORT` is given. A first install that fails leaves no service and keeps the data; host packages already provisioned are not undone. Deployment then uses immutable CI artifacts and preserves persistent state independently of the application tree.

## Operational constraints
AEGIS performs destructive storage operations and must be validated on disposable devices before production promotion. Production data requires independent backups. Kernel/driver, block-device, filesystem and Samba/NFS behavior remain dependent on the actual host environment.

## Sources
`tools/install-webui.sh`, `tools/systemd/aegis.service`, `tools/ci/install-release.sh`, [[Operations_and_Recovery|Operations and Recovery]], [[CI_CD_Pipeline|CI/CD Pipeline]].

## Version history
| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-22 | Consolidated and updated the obsolete root `REQUIREMENTS.md` into the public AEGIS Knowledge Base. |
| 1.1.0 | 2026-12-23 | Node.js contract, current dependency set and actual state path. |
| 1.2.0 | 2026-12-23 | Fail-safe deploy and rollback, stricter runtime selection. |
| 1.3.0 | 2026-12-24 | Current dependency set, public share URL setting. |
| 1.4.0 | 2026-12-29 | Removed public share unit, RPC and state. |
