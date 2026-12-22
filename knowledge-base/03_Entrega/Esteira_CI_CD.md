---
title: "Esteira GitLab CI/CD AEGIS"
version: 1.1.0
updated: "2026-12-21"
status: active
doc_type: procedure
domain: delivery
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Esteira GitLab CI/CD AEGIS

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Fluxo atual
```mermaid
flowchart TD
  PUSH["Push / MR"] --> PRE["Precheck reuse-validation"]
  PRE --> VALID["Lint, builds, typecheck, testes e child pipeline"]
  VALID --> PKG["Build Release (main)"]
  PKG --> STG["Deploy Staging (SSH)"]
  STG --> E2E["E2E Staging"]
  E2E --> TAG["Release Tag"]
  TAG --> GH["Publish GitHub se habilitado"]
  GH --> PROD["Deploy Production se configurado"]
```
A publicação GitHub é condicional (AEGIS_PUBLISH_GITHUB=true); o deploy produção exige variáveis AEGIS_PROD_*. A ordem de dependências reais está em .gitlab-ci.yml. A configuração atual cria um único artefato por SHA e o promove sem rebuild na produção.

## Componentes
- tools/ci/child-pipeline.mjs, test-plan.mjs, run-tests.mjs e merge-durations.mjs: testes paralelos e histórico de duração.
- tools/ci/reuse-validation.sh: reaproveita somente pipeline push anterior bem-sucedido com árvore idêntica; falha fecha e roda validação.
- tools/ci/validation-summary.mjs: evidência por gate.
- tools/ci/package-staging-artifact.sh, deploy-staging.sh, e2e-staging.mjs: pacote e validação staging.
- tools/ci/release-tag.sh: tag vYYYY.MM.NNNNNN.
- tools/ci/publish-github.sh: publicação controlada; deploy-prod.sh e aegis-install-release.sh: promoção e instalação.
- tools/ci/public-surface.mjs: trava de exposição de arquivos indevidos.

## Evidência histórica
Pipeline #1439 da branch `work/aegis-migration` ficou verde em 2026-12-21 no SHA `937b1e4`: validação, Build Release, Deploy Staging e E2E Staging passaram. Durante a migração, essa branch foi temporariamente habilitada para os gates de package/staging; release tag, GitHub e produção continuam restritos à `main`. Estes resultados não certificam todos os cenários de hardware ou produção.

## Fonte
.gitlab-ci.yml e tools/ci/. Para procedimentos genéricos reutilizáveis, a autoridade é a KB de produção do GitLab MCP, não a cópia em /aegis/temp.
