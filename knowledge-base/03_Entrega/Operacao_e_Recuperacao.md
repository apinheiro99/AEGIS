---
title: "Operação, backup e recuperação"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: operations
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Operação, backup e recuperação

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Host e serviços
Backend nativo systemd, processo administrativo privilegiado; instalador tools/install-webui.sh gerencia dependências, serviços e driver externo. **Não executar instalador como teste de leitura**.

## Backup/restore
system/backupCatalog.ts define categorias de backup. Arquivo .nrb pode ter criptografia; extensão não prova criptografia. Restore deve fazer preview, staging e commit explícito. Não presumir consistência transacional de todos os JSON e bancos SQLite WAL nem cobertura de todos os segredos e estados. Boot snapshots são domínio diferente do backup de configuração.

## Monitoramento
Workers locais: paridade, métricas, cache mover, backup, rclone, atualizações, atividade e estatísticas LXC. Não há scheduler distribuído nem journal transacional universal.

## Fontes
docs/architecture.md §8, §10–11; backend/src/system, metrics, activity, update.
