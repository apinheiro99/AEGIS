---
title: Modelo Padrão de Documento da Knowledge Base
alias: Template Padrão
version: 2.7.1
updated: 2026-12-16
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: false
rag:
  index: true
---

# 🧠 {{Título do Documento}}

## 📘 Histórico de versões deste modelo

| Versão | Data | Mudança |
|---|---|---|
| 2.7.1 | 2026-12-16 | Histórico no início, tipos completos e alinhamento das estruturas ao framework |
| 2.7.0 | 2026-12-05 | Modelo vigente anterior |

> [!NOTE]
> Este arquivo é um template. Remova instruções e seções não aplicáveis. Não force conteúdo só para preencher estrutura.

## 📋 Frontmatter para copiar

```yaml
---
title: "{{Título completo}}"
version: 1.0.0
updated: "{{YYYY-MM-DD}}"
status: active
doc_type: "{{concept | procedure | troubleshooting | reference | checklist | decision | incident | status | index | standard}}"
domain: "{{dominio}}"
authority: "{{canonical | supporting | historical}}"
source_of_truth: false
rag:
  index: true
---
```

Campos opcionais — adicione somente quando houver necessidade real:

```yaml
alias: "{{Nome curto}}"
tags:
  - "{{tag1}}"
created: "{{YYYY-MM-DD}}"
supersedes: "{{Documento_anterior.md}}"
scope:
  - "{{assunto}}"
```

---

# 📘 Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| {{versão mais recente}} | {{YYYY-MM-DD}} | {{mudança}} |
| 1.0.0 | {{YYYY-MM-DD}} | Criação |

> Manter o histórico imediatamente após o título e antes do conteúdo técnico, sempre com a versão mais recente no topo da tabela.


---

# 🎯 Objetivo

Explique em poucas linhas o objetivo específico deste documento.

---

# 🧭 Contexto

Inclua apenas o contexto necessário para compreender o assunto.

Quando versão do software, ambiente, plataforma ou origem da informação mudarem a validade do conteúdo, registre isso aqui ou na seção específica. **Não crie campos de metadados adicionais só por formalidade.**

Remova esta seção se o contexto já estiver claro pelo objetivo.

---

# 🧩 Conteúdo principal

Substitua este heading por headings específicos do assunto.

Exemplo:

```md
## Validar montagem NFS após reboot
```

e não apenas:

```md
## Validação
```

Cada seção deve tentar permanecer compreensível quando recuperada isoladamente.

---

> [!TIP]
> A partir daqui, use apenas as seções adequadas ao `doc_type`. As estruturas por tipo estão no fim deste arquivo; não crie seções vazias ou genéricas só para completar um modelo.

# 🔗 Ver também

Use links apenas quando houver relação útil e, quando importante, diga qual é a relação.

Exemplos:

- Depende de [[Documento relacionado]]
- Diagnostica [[Documento relacionado]]
- Substitui [[Documento relacionado]]

---


# 📚 Estruturas específicas por tipo

## Concept

```text
Histórico de versões
Objetivo
Definição
Arquitetura / funcionamento
Componentes
Relações
Limitações
Ver também
```

## Procedure

```text
Histórico de versões
Objetivo
Pré-requisitos
Estado inicial esperado
Procedimento
Validação
Rollback / recuperação
Riscos
Ver também
```

## Troubleshooting

```text
Histórico de versões
Sintoma
Impacto
Causas prováveis
Diagnóstico
Solução
Validação
Prevenção
Ver também
```

## Reference

```text
Histórico de versões
Escopo
Tabela / comandos / sintaxe
Notas críticas
Ver também
```

## Checklist

```text
Histórico de versões
Objetivo
Checklist
Resultado esperado
Procedimento canônico
```

## Decision

```text
Histórico de versões
Contexto
Problema
Decisão
Alternativas consideradas
Justificativa
Consequências
Estado
Links relacionados
```

## Incident

```text
Histórico de versões
Data
Impacto
Sintomas
Linha do tempo
Causa raiz
Correção
Validação
Prevenção
Documentos atualizados
```

## Status

```text
Histórico de versões
Data
Escopo
Estado atual
Bloqueios
Próximos passos
```

## Index

```text
Histórico de versões
Escopo
Arquitetura
Ordem de leitura
Fontes canônicas
Procedimentos
Troubleshooting
Referências
Decisões
Incidentes
```

---

## Standard

```text
Histórico de versões
Objetivo e escopo
Regras normativas
Critérios de validação
Ver também
```

## 🔗 Referências do framework

- [[01_Procedimento_de_Preenchimento_do_Modelo|Framework de Engenharia da Knowledge Base]]
- [[02_Guia_Preenchimento|Guia Prático de Aplicação]]