---
title: "AEGIS — Knowledge Base"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: index
domain: aegis
authority: canonical
source_of_truth: false
rag:
  index: true
---

# AEGIS — Knowledge Base

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Comece aqui
O MCP deve abrir este índice e selecionar o documento conforme a pergunta. **A KB descreve o sistema; código, configuração e runtime são a verdade da implementação.** Para tarefas em andamento consulte NOMOS/Taiga.

| Pedido | Documento |
|---|---|
| O que é AEGIS, o que existe e o que falta? | [[00_Visao_Geral/Estado_Implementacao]] |
| Arquitetura e componentes | [[01_Arquitetura/Componentes_e_Fronteiras]] |
| Discos, array, paridade e recuperação | [[02_Storage/NonRAID_e_Operacoes]] |
| SnapRAID ou iSCSI | [[02_Storage/SnapRAID_e_iSCSI_Planejados]] |
| CI/CD, pipelines, release e deploy | [[03_Entrega/Esteira_CI_CD]] |
| Instalação, backup, serviços | [[03_Entrega/Operacao_e_Recuperacao]] |
| Autenticação, usuários, compartilhamento público | [[04_Seguranca/Identidade_e_Fronteiras]] |
| APIs, persistência e integração | [[01_Arquitetura/API_e_Persistencia]] |
| Testes e evidências | [[05_Qualidade/Testes_e_Evidencias]] |
| Riscos e lacunas conhecidos | [[05_Qualidade/Riscos_e_Pendencias]] |
| Arquivos de CI que parecem sobras | [[03_Entrega/Artefatos_Temporarios_CI]] |

## Regras de consulta
1. Leia o documento específico inteiro antes de responder; siga os wikilinks relacionados.
2. Diferencie **implementado no código**, **validado em CI**, **validado no host** e **planejado**.
3. Nunca apresente um plano ou documentação histórica como feature entregue.
4. Para ações em discos e produção, consulte o estado real e peça autorização operacional específica.
5. Esta base não substitui [[../docs/architecture.md|architecture.md]] nem a configuração vigente; o link ao arquivo do repositório é referência externa à KB.

## Domínios
- [[00_Visao_Geral/00_Index|Visão geral]]
- [[01_Arquitetura/00_Index|Arquitetura]]
- [[02_Storage/00_Index|Storage]]
- [[03_Entrega/00_Index|Entrega e operações]]
- [[04_Seguranca/00_Index|Segurança]]
- [[05_Qualidade/00_Index|Qualidade]]
- [[00_Framework_Doc/03_Modelo_Padrao|Modelo de documentação]]

## Integrações e publicação
- [[06_MCP/Modelo_de_Consulta_e_Operacao|MCP e IA: contrato proposto]]
- [[04_Seguranca/Repositorio_Privado_e_Segredos|Repositório privado e segredos]]
- [[03_Entrega/Seguranca_da_Publicacao|Controles de publicação]]

## Auditoria contínua
- [[07_Auditoria/00_Index|07 — Auditoria contínua]]
- [[07_Auditoria/Auditoria_2026-12-21|Auditoria 2026-12-21]]
- [[07_Auditoria/Decisoes_Pendentes|Decisões pendentes]]
