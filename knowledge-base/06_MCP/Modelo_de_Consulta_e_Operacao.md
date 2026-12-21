---
title: "MCP e operação assistida por IA — contrato proposto"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: architecture
authority: supporting
source_of_truth: false
rag:
  index: true
---

# MCP e operação assistida por IA — contrato proposto

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Revisão de código e inventário sanitizado. |

## Estado
A integração de um MCP específico do AEGIS é **planejada**; esta documentação não demonstra MCP AEGIS implementado ou autorizado a alterar hardware. O GitLab MCP existente possui ferramenta de documentação e serve de referência conceitual, não de prova de integração do AEGIS.

## Fluxo proposto
```mermaid
flowchart TD
  Q["Solicitação do operador"] --> KB["MCP consulta índice e documentos"]
  KB --> OBS["Consulta read-only do estado real"]
  OBS --> P{"Mudança de estado?"}
  P -->|Não| R["Resposta com evidência e limites"]
  P -->|Sim| A["Verificação de permissões e autorização explícita"]
  A --> V["Pré-condições: identidade, saúde, impacto"]
  V --> EX["Operação pelo contrato oficial"]
  EX --> AUD["Auditoria e verificação posterior"]
```

## Requisitos antes de implementar
- Documentação versionada e vinculada ao SHA do software; navegação por índice e wikilinks.
- Separação de leitura e escrita, com escopo de permissões por operação.
- Comandos de disco, paridade, mounts, contas e produção exigem autorização específica e trilha de auditoria.
- Nunca usar REACH, SSH ou Git direto para contornar permissões de um MCP sem autorização prévia explícita.
- Verificar identidade estável, estado do host e idempotência; operações destrutivas devem falhar fechadas.
- O MCP não deve afirmar sucesso com base apenas no retorno de um comando: reconsultar estado real.
- Não expor secrets ou configurações privadas por documentação ou ferramentas de diagnóstico.

## Referências
[[../00_Visao_Geral/Estado_Implementacao]], [[../01_Arquitetura/API_e_Persistencia]], [[../04_Seguranca/Repositorio_Privado_e_Segredos]], [[../05_Qualidade/Riscos_e_Pendencias]].
