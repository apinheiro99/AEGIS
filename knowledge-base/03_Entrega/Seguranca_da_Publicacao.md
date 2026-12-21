---
title: "Controles de publicação e promoção"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: reference
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Controles de publicação e promoção

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Revisão de código e inventário sanitizado. |

## Estado do pipeline
A .gitlab-ci.yml define validação em branches, pacote e deploy de staging na main, E2E, release tag, publicação opcional no GitHub e deploy opcional em produção. A publicação externa depende de flag e variáveis protegidas. O deploy produção depende de configuração específica; não inferir que está ativo.

## Observações do código
- public-surface.mjs analisa arquivos rastreados e reporta categoria/localização, sem imprimir o valor encontrado.
- publish-github.sh usa force-with-lease em main remota; não é push estritamente fast-forward.
- deploy-prod.sh entrega artefato por SSH e executa instalador remoto privilegiado.
- deploy-staging.sh e E2E dependem de credenciais de staging e host preparados.
- reuse-validation.sh exige árvore idêntica e pipeline anterior bem-sucedido para reutilizar validação; caso contrário roda gates.

## Limites e riscos
Não presumir que um push para branch não dispara CI; ele pode executar os gates de validação. Não fazer push sem ordem explícita. Revisar a política de force-with-lease e o escopo do scanner antes de declarar publicação segura. Ver [[../04_Seguranca/Repositorio_Privado_e_Segredos]].
