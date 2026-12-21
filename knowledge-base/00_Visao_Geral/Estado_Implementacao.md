---
title: "Estado da implementação AEGIS"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: status
domain: aegis
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Estado da implementação AEGIS

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Baseline verificado
Checkout local em main 55a6127 (tag v2026.12.000002) na inspeção inicial. O desenvolvimento de documentação ocorre na branch docs/aegis-knowledge-base. O documento docs/architecture.md foi revisado anteriormente em 2026-12-16 e contém **trechos desatualizados sobre CI/CD**; usar a configuração .gitlab-ci.yml atual para delivery.

## Implementado no código
- Aplicação administrativa React/TypeScript, backend Express/Node privilegiado, CLI, serviço de links públicos e biblioteca shared.
- NonRAID: status, layout, fila de operações, importação, paridade, cache Btrfs, shares, mergerFS, SMB/NFS.
- Inventário/SMART, métricas, atividades, usuários, autenticação, Docker/LXC, backups, rclone, conectividade e update legados.
- CI/CD GitLab com testes, staging, E2E, tags e publicação opcional GitHub, produção condicional.

## Ainda não implementado como produto
- Engine SnapRAID e semântica de paridade assíncrona.
- Gerenciador de sessões/targets iSCSI dentro do backend AEGIS.
- Modelo multi-engine e decisão de configuração por pool/instalação.
- Não confundir serviços open-iscsi do host com gerenciamento iSCSI pelo aplicativo.

## Limites de prova
A existência de código ou rota **não prova funcionamento em hardware real**. Evidência CI demonstra os gates executados naquele SHA; a cobertura de hardware, paridade e recuperação é incompleta. Consulte [[../05_Qualidade/Testes_e_Evidencias]] e [[../05_Qualidade/Riscos_e_Pendencias]].

## Fontes
docs/architecture.md, backend/src/, src/, cli/, packages/shared/, .gitlab-ci.yml.

## Integração futura
O MCP AEGIS é planejado; não existe evidência de implementação funcional na árvore auditada. Ver [[../06_MCP/Modelo_de_Consulta_e_Operacao]]. O repositório privado contém configuração operacional e segredos; sua estrutura está descrita de forma sanitizada em [[../04_Seguranca/Repositorio_Privado_e_Segredos]].
