<p align="center"><img src="./public/aegis-banner.svg" alt="AEGIS — Adaptive Storage Platform"></p>

<h1 align="center">AEGIS</h1>
<p align="center"><strong>Adaptive Engine for Governance and Integrity of Storage</strong></p>
<p align="center"><strong>Adaptive Storage Platform</strong> for discovering, protecting and orchestrating heterogeneous Linux storage.</p>

<p align="center">
  <img alt="Debian 13" src="https://img.shields.io/badge/Debian_13-supported-A81D33?logo=debian&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-full_stack-3178C6?logo=typescript&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-Web_UI-61DAFB?logo=react&logoColor=111827">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-API-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="License GPL-2.0" src="https://img.shields.io/badge/license-GPL--2.0-blue">
</p>


> **Install it with your AI agent.** Copy [one prompt](#install-it-with-your-ai-agent) into Claude Code, Codex or any coding agent and it installs AEGIS for you.

## Why AEGIS

AEGIS is an engineering-focused storage platform built to turn a clean Linux host and raw disks into an observable, manageable storage system. The project combines host-level storage operations with a modern Web UI, REST API, CLI/TUI, authentication, automation, recovery workflows, and operational telemetry.

AEGIS is designed around **two complementary protection models: NonRAID and SnapRAID**, with mergerFS providing unified file-level aggregation. NonRAID supplies the current real-time array engine; SnapRAID is the approved asynchronous parity direction. AEGIS owns the control plane around discovery, policy, lifecycle, observability and recovery while keeping the underlying Linux primitives explicit.

## What it does today

- Discovers and manages parity, data, and cache disks.
- Supports one or two parity disks and heterogeneous data disks.
- Provides guided array setup/import and disk add/remove workflows.
- Builds unified storage and sharing workflows with mergerFS, Samba, and NFS.
- Provides mirrored cache, scheduled mover operations, and parity-check scheduling.
- Exposes host, disk, CPU, memory, network, temperature, and I/O telemetry.
- Manages users, groups, shares, Docker containers, and LXC containers.
- Includes an authenticated file browser with upload, edit, search, media viewing, and public share links.
- Supports local/remote backups with rclone, restore workflows, Apprise notifications, TLS, Tailscale, TOTP, and passkeys.
- Provides REST API access plus the `aegisctl` CLI/TUI.
- Runs as native Linux services under systemd; no telemetry is sent by AEGIS.

## Engineering focus

AEGIS is developed as a production engineering project rather than a UI-only fork. Current work emphasizes reproducible Debian 13 deployment, automated disk discovery, safe host operations, explicit recovery paths, immutable CI/CD promotion, ephemeral staging, and end-to-end validation against disposable block devices before production promotion.

The staging model intentionally starts from a clean Debian host with raw virtual disks. A release must discover and operate that environment through the same paths expected in production.

## Architecture at a glance

```mermaid
flowchart LR
    OP[Operator] --> UI[React Web UI / CLI]
    UI --> API[TypeScript / Express control plane]
    API --> DISC[Disk discovery + identity]
    API --> NR[NonRAID / nmdctl]
    API -. approved direction .-> SR[SnapRAID]
    NR --> DISKS[Heterogeneous block devices]
    SR --> DISKS
    DISKS --> M[mergerFS / shares]
    API --> HOST[systemd / SMART / users / metrics]
    M --> NET[SMB / NFS / Browse / Public Links]
```

The privileged backend is the orchestration boundary for host operations. Public share delivery is isolated in a separate unprivileged process and communicates with the backend through a narrow local RPC boundary.

For the deeper design, see [`docs/architecture.md`](docs/architecture.md).

## Development

```bash
npm install
npm run dev
```

Backend:

```bash
cd packages/backend
npm install
npm run dev
```

Full validation:

```bash
npm run test:all
```

## Installation

AEGIS targets a dedicated **Debian 13** host. The installer builds the required NonRAID kernel component and configures host-level services, so use a disposable VM for development/staging rather than a system container.

```bash
git clone https://github.com/apinheiro99/AEGIS.git
cd AEGIS
sudo ./install.sh
```

`install.sh` builds AEGIS and installs it. Persistent data lives in `/projects/aegis-private`: if it is there, settings and host files come back from it; if not, it is created from zero.

### Install it with your AI agent

Paste into Claude Code, Codex or any agent with terminal access on the target host:

```text
Install AEGIS from https://github.com/apinheiro99/AEGIS on this dedicated Debian 13 host.

- Read README.md first and confirm with me that this host is dedicated to AEGIS.
- Clone the repository and run: sudo ./install.sh
- It reuses /projects/aegis-private if it exists and creates it if not; never delete or overwrite it.
- Never format, partition or assign disks, and never start or change an array without asking me.
- Finish only when http://localhost/api/health answers ok, and report every command run.
```

> **Development status:** AEGIS performs destructive storage operations. Keep independent backups of any data used outside disposable test environments.

## Project lineage

AEGIS began from the GPL-2.0-licensed `nonraid-webui` project and continues to use the `qvr/nonraid` kernel driver and `nmdctl`. AEGIS is an independent engineering evolution with its own architecture, automation, staging model, roadmap, and product identity. Upstream copyrights and the GPL-2.0 license remain applicable to inherited code.

## License

GPL-2.0. See [`LICENSE`](LICENSE).
