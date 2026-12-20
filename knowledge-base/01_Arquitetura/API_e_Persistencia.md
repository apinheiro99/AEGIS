---
title: "API e persistência"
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

# API e persistência

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## API administrativa
Express, prefixo /api; famílias: status/system/metrics, array/disks/disk-queue/parity/cache, shares/users/groups/browse/share-links, docker/lxc/apps, rclone, auth/tls/ssh, services/settings/update. O gate geral de autenticação protege rotas administrativas; rotas de auth têm regras próprias. Token read-only é limitado por verbo, não por garantia de ausência de efeitos em GET.

## Estado e autoridade
- Driver/superblock: layout e paridade; kernel/udev/mount table: dispositivos e mounts.
- JSON: settings, fila de discos, shares, auth, atividades e outros estados.
- SQLite WAL: métricas e links públicos em bancos distintos.
- Linux/Samba: contas e permissões efetivas.
- Arquivos privados: credenciais e certificados; nunca armazenar na KB.

## Limites
Não há contrato OpenAPI versionado formalmente demonstrado. Não assumir atomicidade global de JSON/SQLite ou de operações host. Ver docs/architecture.md §7–8 e backend/API.md.
