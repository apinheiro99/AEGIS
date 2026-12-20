---
title: "Testes e evidências de funcionamento"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: quality
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Testes e evidências de funcionamento

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Níveis de evidência
1. Código existe: prova de implementação, não execução.
2. Teste automatizado verde: prova somente do contrato e cenário testado.
3. Pipeline verde: prova do SHA e dos gates executados.
4. Staging/E2E: prova de fluxo no ambiente e fixture respectivos.
5. Hardware real/produção: exige evidência própria de integridade e recuperação.

## Cobertura existente
npm test (Vitest), lint (oxlint), build TypeScript/Vite, backend typecheck/build, shared tests e testes de tools/ci. O child pipeline distribui testes por duração. Pipeline #1404 main sucesso observado. Pipeline #1360 teve staging/E2E verde em execução anterior.

## Lacunas
A arquitetura de 2026-12-16 identificou pouca cobertura para driver e falhas reais, fila, restore, ACL, serviços e concorrência. O arquivo tools/tests/boot-safety.sh depende de host real e de mapa de seis dispositivos; não é teste portátil. Reavaliar essa lacuna no código atual.

## Fontes
.gitlab-ci.yml, tools/tests/, src/**/*.test.ts, backend/test/, docs/architecture.md §13.
