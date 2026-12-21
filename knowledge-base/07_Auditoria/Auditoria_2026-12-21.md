---
title: "Auditoria AEGIS 2026-12-21 — evidências e continuidade"
version: 1.0.0
updated: "2026-12-21"
status: in_progress
doc_type: audit
domain: audit
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Auditoria AEGIS — 2026-12-21

**Escopo:** código, documentação, CI/CD, identidade AEGIS, legado, integração MCP e planejamento de gates A/B/C. **Não concluída**: ainda faltam análise de logs de jobs, staging real, snapshots ESXi e verificação de Sprint 198.

**Baseline auditada:** main local `55a6127`; documentação desta branch em revisão; auditoria técnica segregada em `audit/aegis-system-2026-12-21`. GitLab main pipeline #1404 teve status success; #1400 e #1388 tiveram status failed. O status isolado não comprova deploy opcional ou publicação GitHub.

## Achados com fontes verificáveis

| ID | Situação | Evidência | Impacto | Próximo passo |
|---|---|---|---|---|
| A-01 | Aberto | `docs/architecture.md` cita revisão 2026-12-16 e SHA anterior | Pode descrever estado desatualizado | Confrontar módulos, contratos e testes |
| A-02 | Aberto | `package.json` usa nome `nonraid-webui`; `REQUIREMENTS.md` e systemd ainda usam legado | Marca antiga e contratos persistentes | Inventário e migração segura |
| A-03 | Aberto | `tools/ci/publish-github.sh` usa `--force-with-lease` | Histórico remoto pode mudar | PO definir política |
| A-04 | Aberto | `tools/ci/public-surface.mjs` inspeciona arquivos rastreados | Não valida pacote, logs e runtime | Gate de pacote |
| A-05 | Planejado | `.gitlab-ci.yml` tem jobs de lint/build/testes, staging/E2E e release, mas não gates A/B/C formais | Falta contrato de regressão visual | Definir gates |
| A-06 | Não comprovado | Não foi localizada configuração Playwright no checkout inspecionado; há `public/favicon.png` e `public/favicon.svg` | Baseline visual ausente; PNG exige verificação de uso | Inventariar assets e staging |
| A-07 | Decisão PO | `backend/src/unraidImport` e `src/components/settings/ImportUnraidWizard.tsx` | Compatibilidade de importação pode ser desejável | Decidir retenção |
| A-08 | Investigação | `src` React; `backend/src` Express; `tools` CI/install/systemd/testes | Reorganização sem mapa pode quebrar imports | Inventariar dependências |
| A-09 | Aberto | GitLab pipelines main #1404 success, #1400/#1388 failed | Histórico de falhas não explicado | Inspecionar jobs/logs |
| A-10 | Não comprovado | Publicação GitHub e deploy produção são condicionais na CI | Verde não significa entrega ponta a ponta | Conferir jobs/artefatos |

## Gates candidatos — proposta, não decisão

**A:** lint, build, typecheck, unitários, contratos, integridade e scanner do pacote público. **B:** staging isolado, provisionamento de fixture/snapshot aprovado, E2E real, recuperação. **C:** Playwright com screenshots baseline, viewport fixo e comparação visual controlada. A automação de ESXi/vSphere exige contrato de acesso, identificação de VM/snapshot, reversão e isolamento antes de qualquer script.

## Regra de produto e licenciamento

A marca final é **AEGIS**. Porém, `NonRAID` continua identificando o motor de paridade existente; `Unraid` também identifica formato de importação legado. Não apagar compatibilidade ou atribuições GPL por renomeação estética. Não alterar nomes de serviços, paths persistentes ou formatos sem plano de migração.

## Retomada

Ler este capítulo e o relatório independente, inspecionar os arquivos citados, atualizar `architecture.md` após cotejo com código, investigar pipeline #1404 e falhas anteriores, verificar Sprint 198 no sistema de trabalho, consultar o PO sobre decisões listadas em [[Decisoes_Pendentes]], e somente então recomendar integração. **Não houve push, merge, tag, fechamento de sprint ou alteração em hardware.**
