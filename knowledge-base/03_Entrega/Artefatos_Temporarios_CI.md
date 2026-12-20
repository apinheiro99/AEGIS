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

## Decisão: preservar a geração, não versionar resultados
Os três diretórios **não são sobras funcionais**:
- ci-plan/: child pipeline YAML, manifesto de shards e histórico de duração; consumido pelo trigger GitLab.
- ci-results/: tempos de shards e histórico agregado para balanceamento de testes.
- ci-summary/: resultados JSON/TXT dos gates, coletados como artifacts para observabilidade.

O conteúdo encontrado no checkout é gerado localmente e não é rastreado pelo Git; os scripts e a configuração CI ainda dependem desses caminhos. Apagar os diretórios agora não melhora o código e pode remover evidência local útil. Não removidos. Ver [[Esteira_CI_CD]].
