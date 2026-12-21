---
title: "Diretórios ci-plan, ci-results e ci-summary"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: delivery
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Diretórios ci-plan, ci-results e ci-summary

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Decisão: geração exclusiva na esteira, sem resultados locais versionados
Os três diretórios **não são sobras funcionais**:
- ci-plan/: child pipeline YAML, manifesto de shards e histórico de duração; consumido pelo trigger GitLab.
- ci-results/: tempos de shards e histórico agregado para balanceamento de testes.
- ci-summary/: resultados JSON/TXT dos gates, coletados como artifacts para observabilidade.

Os scripts e a configuração CI utilizam esses caminhos apenas durante a execução automatizada. Os resíduos locais foram removidos pelo operador; não executar scripts manualmente para recriá-los. Ver [[Esteira_CI_CD]].

## Correção operacional (2026-12-20)
As pastas locais geradas foram removidas pelo operador; scripts de CI geram os artefatos **dentro do pipeline**. Não há motivo para mantê-las no checkout de desenvolvimento. A existência de referências aos caminhos nos scripts não exige executar os scripts manualmente. Este documento substitui a recomendação anterior de preservar os diretórios locais.
