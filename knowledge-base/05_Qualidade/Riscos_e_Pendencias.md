---
title: "Riscos, pendências e decisões abertas"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: status
domain: quality
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Riscos, pendências e decisões abertas

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Confirmado como pendente no inventário
- SnapRAID e controle iSCSI ainda não integrados à aplicação.
- Decisões de modelo multi-engine, owner do boot e persistência iSCSI.
- Cobertura real de falhas e recuperação em hardware insuficiente para certificação.

## Achados históricos que precisam de revalidação no HEAD
- Fallback de trust proxy irresolvível para confiança ampla.
- TLS inválido podendo cair para HTTP.
- Múltiplas rotas de mutação de topologia sem lock global demonstrado.
- Riscos de extração de backup privilegiada e recuperação incompleta.
- Teste de boot com expectativa fixa de seis mapeamentos.

## Documentação desatualizada
docs/architecture.md §11.1 e §14 ainda afirmam CI/CD não concluído, contrariando a .gitlab-ci.yml presente e o pipeline #1404 verde. **Não usar essas afirmações como estado atual.** Atualizar architecture.md em tarefa específica posterior, sem misturar com esta KB.

## Próximas validações
Auditar comportamento do HEAD e runtime antes de converter riscos históricos em bugs atuais. Abrir issues no NOMOS para trabalho vivo. [[../00_Visao_Geral/Estado_Implementacao]].

## Riscos identificados na segunda revisão
- O scanner de superfície pública cobre somente arquivos rastreados; a publicação de pacotes, logs e valores de runtime requer controles independentes.
- A publicação GitHub usa `--force-with-lease`, não uma garantia de fast-forward.
- A Knowledge Base deve identificar a integração MCP como proposta, não como capacidade entregue.
- Credenciais e configuração privada devem permanecer fora da base pública. [[../04_Seguranca/Repositorio_Privado_e_Segredos]].
