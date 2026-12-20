---
title: "NonRAID e operações de storage"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: storage
authority: canonical
source_of_truth: false
rag:
  index: true
---

# NonRAID e operações de storage

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Implementado
NmdClient e RealNmdClient chamam ferramentas do driver; slots P=0, Q=29 e dados intermediários; superblock mantém layout. Import preview é separado do commit. Fila diskQueue serializa mudanças e persiste estado; falha pausa a fila. Batch de layout não inicia automaticamente a paridade.

Shares usam mergerFS/bind e exports SMB/NFS; cache Btrfs RAID1 é independente da proteção NonRAID. Evacuação/movimentação não tem a mesma garantia de journal durável da fila.

## Regras operacionais
- Nunca inferir identidade de disco somente de /dev/sdX.
- Revalidar tamanho, serial, slot, mounts, saúde e operação pendente antes de mutar.
- Rebuild/resync/clear e configuração de layout são operações distintas.
- Não repetir automaticamente uma operação interrompida sem reconciliação.
- Não declarar paridade saudável por inferência da UI.

## Prova
Implementação localizada em backend/src/nmd/, diskQueue/, parity/, cache/, shares/, emptyDisk/, fileMove/ e routes/array.ts. Operação real com hardware e tolerância a falhas requer validação específica.
