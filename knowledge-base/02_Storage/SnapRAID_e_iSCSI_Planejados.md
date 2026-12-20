---
title: "SnapRAID e iSCSI — direção planejada"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: status
domain: storage
authority: canonical
source_of_truth: false
rag:
  index: true
---

# SnapRAID e iSCSI — direção planejada

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Não entregue
Não existe engine SnapRAID integrada nem controlador de sessão iSCSI no backend inspecionado. Os serviços open-iscsi/iscsid do host e o teste tools/tests/boot-safety.sh não equivalem a API de gestão de targets.

## Direção
```mermaid
flowchart TD
  T["Target iSCSI externo"] --> I["open-iscsi no Linux (futuro controle)"]
  I --> D["Inventário e validação de identidade"]
  D --> N["NonRAID existente"]
  D --> S["SnapRAID futuro"]
  N --> M["mergerFS e shares"]
  S --> M
```
SnapRAID possui paridade offline/assíncrona; não representar como rebuild em tempo real. Reconciliar iSCSI antes de iniciar engine e shares. Definir modelo de engine, configuração e persistência antes de codificar. Ver docs/architecture.md §12.
