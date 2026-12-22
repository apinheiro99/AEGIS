---
title: "Estado da implementação AEGIS"
version: 1.1.0
updated: "2026-12-21"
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
A migração de identidade/layout foi consolidada na branch `work/aegis-migration`. A aplicação usa `packages/backend`, `packages/cli`, `packages/share-server`, `packages/public-share` e `packages/shared`; o SPA administrativo permanece em `src/`. Runtime AEGIS usa `/opt/aegis`, `/var/lib/aegis`, `/run/aegis`, `aegis.service`, `aegis-share-server.service` e a conta `aegis-share`. O instalador preserva estado legado por cópia e mantém UID/GID na renomeação da conta de share.

## Implementado e validado
- Aplicação administrativa React/TypeScript, backend Express/Node privilegiado, `aegisctl` (com alias `nwctl` de compatibilidade), share-server e biblioteca `@aegis/shared`.
- NonRAID: status, layout, fila, importação, paridade, cache Btrfs, shares, mergerFS, SMB/NFS.
- Inventário/SMART, métricas, usuários, autenticação, Docker/LXC, backups, rclone, conectividade e updates.
- Pipeline #1439 verde no SHA `937b1e4`: build release, deploy staging e E2E real da fixture, incluindo disco virtual, array, XFS, mount, escrita/leitura e persistência após restart.

## Ainda não implementado como produto
- Engine SnapRAID e semântica de paridade assíncrona.
- Gerenciador de sessões/targets iSCSI dentro do backend AEGIS.
- Modelo multi-engine e decisão de configuração por pool/instalação.
- Não confundir serviços open-iscsi do host com gerenciamento iSCSI pelo aplicativo.

## Limites de prova
A existência de código ou rota **não prova funcionamento em hardware real**. Evidência CI demonstra os gates executados naquele SHA; a cobertura de hardware, paridade e recuperação é incompleta. Consulte [[../05_Qualidade/Testes_e_Evidencias]] e [[../05_Qualidade/Riscos_e_Pendencias]].

## Fontes
docs/architecture.md, packages/backend/src/, src/, packages/cli/, packages/share-server/, packages/public-share/, packages/shared/, .gitlab-ci.yml.

## Integração futura
O MCP AEGIS é planejado; não existe evidência de implementação funcional na árvore auditada. Ver [[../06_MCP/Modelo_de_Consulta_e_Operacao]]. O repositório privado contém configuração operacional e segredos; sua estrutura está descrita de forma sanitizada em [[../04_Seguranca/Repositorio_Privado_e_Segredos]].
