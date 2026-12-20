---
title: "Componentes e fronteiras"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: architecture
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Componentes e fronteiras

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Topologia
```mermaid
flowchart LR
  UI["React Admin SPA"] --> API["Express backend (privilegiado)"]
  CLI["CLI"] --> API
  API --> L["Linux: driver, systemd, mounts, SMART"]
  API --> DB["JSON + SQLite"]
  API --> RPC["Unix socket RPC"]
  RPC --> PUB["Share server (processo separado)"]
  PUBLIC["Public Share SPA"] --> PUB
```
## Responsabilidades
- backend/src/index.ts: inicialização, API e workers.
- backend/src/nmd e routes/array.ts: driver NonRAID, estado e ciclo de vida.
- backend/src/diskQueue, parity, cache, shares: coordenação de storage.
- backend/src/auth, users, shareLinks: autenticação e acesso.
- backend/src/docker, lxc, apps, rclone, system: integrações com Linux.
- src/: UI; cli/: cliente HTTP; public-share/ e share-server/: superfície pública isolada; packages/shared/: contratos compartilhados.
- O código não segue Clean Architecture estrita: handlers também orquestram serviços.

## Princípios
Uma autoridade por fato (driver, kernel, mount table, configuração), operações destrutivas explícitas, identidade estável de disco, recuperação conservadora, KISS/YAGNI.

## Ver também
[[API_e_Persistencia]], [[../02_Storage/NonRAID_e_Operacoes]], [[../04_Seguranca/Identidade_e_Fronteiras]].
