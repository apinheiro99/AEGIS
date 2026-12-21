---
title: "07 — Auditoria contínua"
version: 1.0.0
updated: "2026-12-21"
status: active
doc_type: index
domain: audit
authority: supporting
source_of_truth: false
rag:
  index: true
---

# 07 — Auditoria contínua

Este capítulo preserva achados, evidências, limites, decisões pendentes e próximos passos para que novos chats e futuros operadores retomem o trabalho sem refazer o levantamento inicial. A auditoria técnica completa fica na branch independente `audit/aegis-system-2026-12-21`, arquivo `docs/audit/2026-12-21-aegis-audit.md` (ainda **não publicado nem mergeado**). A referência só será resolvida na main após autorização para integrar as duas branches.

- [[Auditoria_2026-12-21|Auditoria e evidências de 2026-12-21]]
- [[Decisoes_Pendentes|Decisões reservadas ao proprietário]]
- [[../01_Arquitetura/Componentes_e_Fronteiras|Fronteiras arquiteturais]]
- [[../03_Entrega/Esteira_CI_CD|CI/CD]]
- [[../05_Qualidade/Riscos_e_Pendencias|Riscos e pendências]]
- [[../06_MCP/Modelo_de_Consulta_e_Operacao|MCP futuro]]

## Como manter viva
Toda alteração de código deve atualizar status e evidência dos achados afetados, com SHA, teste, resultado e data. Nunca transformar uma hipótese em implementação comprovada. A documentação pública não pode revelar segredos ou endereços privados.
