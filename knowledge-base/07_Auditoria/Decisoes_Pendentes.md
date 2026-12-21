---
title: "Decisões pendentes do proprietário — auditoria AEGIS"
version: 1.0.0
updated: "2026-12-21"
status: pending
doc_type: decision_register
domain: audit
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Decisões reservadas ao proprietário

| ID | Pergunta | Por que não inferir | Estado |
|---|---|---|---|
| D-01 | Remover somente marca antiga da UI ou também migrar nomes de serviços, pacotes e diretórios persistentes? | Pode afetar instalações existentes | Aguardando |
| D-02 | Preservar importação de configurações Unraid? | Recurso de compatibilidade, não branding | Aguardando |
| D-03 | GitHub deve aceitar somente fast-forward, em vez do `--force-with-lease` atual? | Política de histórico e release | Aguardando |
| D-04 | Gate B deve reverter snapshot ESXi antes de cada teste, ou apenas em testes destrutivos? | Custo, estado, isolamento e segurança | Aguardando |
| D-05 | Qual VM, snapshot, escopo de acesso e mecanismo de autorização para automação vSphere? | Pode destruir estado | Aguardando |
| D-06 | Onde manter baselines Playwright e qual política de aprovação de diffs? | Define o contrato visual | Aguardando |
| D-07 | Quais critérios formais encerram a Sprint 198? | Sem cards/aceites não há evidência de conclusão | Aguardando |

Não executar mudanças arquiteturais ou destrutivas sem decisão explícita. Correções documentais verificáveis não substituem decisão de projeto.
