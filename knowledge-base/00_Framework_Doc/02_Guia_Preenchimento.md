---
title: Guia Prático de Aplicação do Framework da Knowledge Base
alias: Guia de Preenchimento
version: 2.7.0
updated: 2026-12-05
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: false
rag:
  index: true
---

# 📋 Guia Prático de Aplicação do Framework da Knowledge Base

> [!NOTE]
> Este guia explica **como executar** as regras definidas em [[01_Procedimento_de_Preenchimento_do_Modelo|Framework de Engenharia da Knowledge Base]]. Para criar um novo documento, use também [[03_Modelo_Padrao|Modelo Padrão]].

## 📘 Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 2.7.0 | 2026-12-05 | Índices tornados condicionais à complexidade real do domínio |
| 2.6.0 | 2026-12-05 | Remoção de metadados RAG sem consumidor comprovado e simplificação final |
| 2.5.0 | 2026-12-05 | Fluxo de leitura enxuto, nomenclatura coerente e legado 1.x reduzido |
| 2.4.0 | 2026-12-05 | Relações semânticas, contexto sob demanda e rastreabilidade até a fonte |
| 2.3.0 | 2026-12-05 | Frontmatter simplificado para núcleo mínimo obrigatório e opcionais sob demanda |
| 2.2.0 | 2026-12-05 | Histórico de versões padronizado com a versão mais recente no topo |
| 2.1.0 | 2026-12-05 | Refinos de findability, contexto de uso e validação simples de recuperação |
| 2.0.0 | 2026-12-05 | Guia reorganizado por função documental, autoridade, manutenção e RAG |
| 1.0–1.3 | 2025-11-02 a 2026-05-03 | Guia original baseado no modelo universal de 13 seções |

---

# 1. Antes de criar qualquer documento

Responder:

1. Quem vai usar esta informação e para resolver qual pergunta ou tarefa?
2. Qual problema este documento resolve?
3. Já existe um documento que resolve isso?
4. Qual é o `doc_type`?
5. Ele representa verdade atual, material auxiliar ou histórico?
6. Deve ser recuperado pelo RAG?
7. Ele será fonte de verdade ou apenas apoio?

Se essas respostas não estiverem claras, pare e classifique antes de escrever.

---

# 2. Como escolher o tipo documental

| Necessidade | doc_type |
|---|---|
| Explicar o que é e como funciona | `concept` |
| Ensinar como executar | `procedure` |
| Diagnosticar e corrigir falha | `troubleshooting` |
| Consultar comando, valor ou sintaxe | `reference` |
| Conferir rapidamente | `checklist` |
| Registrar por que uma escolha foi feita | `decision` |
| Registrar um evento real | `incident` |
| Registrar situação temporária | `status` |
| Navegar pelo domínio | `index` |
| Definir regras globais | `standard` |

---

# 3. Como decidir autoridade

Use:

- `canonical` quando o documento representa conhecimento autoritativo;
- `supporting` quando resume, auxilia ou complementa;
- `historical` quando preserva passado.

Use `source_of_truth: true` somente quando o documento for a referência operacional vigente daquele assunto.

Exemplo:

- procedure principal → canonical + source_of_truth;
- checklist desse procedure → supporting;
- versão antiga → historical.

---

# 4. Como escrever para humano e RAG ao mesmo tempo

## Bom

```md
## Validar se o datastore NFS está montado no ESXi

Execute:

```bash
esxcli storage nfs list
```

O datastore esperado deve aparecer como montado e acessível.
```

## Ruim

```md
## Validação

Execute o comando acima e confira se está certo.
```

O primeiro bloco funciona isoladamente. O segundo depende de contexto anterior.

Quando houver relação importante com outro documento, escreva o vínculo de forma explícita, por exemplo: `Este procedure depende de [[Storage_Architecture]]` ou `Este troubleshooting diagnostica falhas descritas em [[NFS_Remount]]`. Não criar links só porque dois documentos mencionam o mesmo termo.

---

# 5. Headings

Headings devem carregar contexto.

Evitar:

- `## Problema`
- `## Solução`
- `## Validação`

Preferir:

- `## Sintoma de datastore NFS ausente após reboot`
- `## Corrigir remontagem automática do datastore NFS`
- `## Validar remontagem após reinicialização do ESXi`

---

# 6. Como escrever um concept

Estrutura recomendada:

```md
## Objetivo
## Definição
## Arquitetura
## Componentes
## Como funciona
## Relações com outros componentes
## Limitações
## Ver também
## Histórico de versões
```

Um concept explica. Não deve virar procedimento operacional gigante.

---

# 7. Como escrever um procedure

Estrutura recomendada:

```md
## Objetivo
## Pré-requisitos
## Estado inicial esperado
## Procedimento
## Validação
## Rollback ou recuperação
## Riscos
## Ver também
## Histórico de versões
```

Boas práticas:

- passos numerados;
- comandos próximos da explicação;
- resultado esperado explícito;
- validação obrigatória quando possível;
- rollback quando a operação puder causar impacto.

---

# 8. Como escrever troubleshooting

Estrutura:

```md
## Sintoma
## Impacto
## Causas prováveis
## Diagnóstico
## Solução
## Validação
## Prevenção
## Ver também
```

Não transformar troubleshooting em histórico de chat.

---

# 9. Como escrever reference

Reference deve ser rápida.

Exemplos:

- comandos;
- parâmetros;
- paths;
- portas;
- APIs;
- tabelas;
- códigos.

Evitar explicação longa.

Quando o leitor precisar entender “por quê”, linkar para concept ou procedure.

---

# 10. Como escrever checklist

Checklist deve ser curto e acionável.

Exemplo:

```md
## Checklist de validação

- [ ] Serviço ativo
- [ ] Mount presente
- [ ] Permissões corretas
- [ ] Teste de leitura concluído
- [ ] Teste de escrita concluído

Procedimento completo: [[Documento canônico]]
```

Checklist não substitui procedimento.

---

# 11. Como escrever decision

Registrar:

- contexto;
- problema;
- decisão;
- alternativas consideradas;
- justificativa;
- consequências;
- estado.

Não esconder a decisão no meio de um incident ou procedure.

---

# 12. Como escrever incident

Registrar:

- data;
- impacto;
- sintomas;
- causa raiz;
- correção;
- validação;
- prevenção;
- documentos canônicos alterados em consequência.

O incidente preserva o evento. A solução reutilizável deve ser incorporada ao documento vigente.

---

# 13. Como escrever status

Status é transitório.

Deve conter:

- data;
- escopo;
- estado;
- bloqueios;
- próximos passos.

Evitar usar status como fonte canônica permanente.

Prioridade RAG normalmente baixa.

---

# 14. Como construir um índice de domínio

Quando um domínio já tiver conteúdo suficiente para justificar um índice, ele deve permitir navegar sem abrir vinte arquivos. Domínio pequeno não precisa de `00_Index_*` por formalidade.

Estrutura sugerida:

```md
## Escopo
## Arquitetura do domínio
## Ordem de leitura
## Fontes canônicas
## Procedimentos
## Troubleshooting
## Referências
## Decisões
## Incidentes relevantes
## Histórico / legado
```

Não copiar conteúdo completo para o índice.

---

# 15. Legado do framework 1.x

O antigo modelo universal de 13 seções é **legado**. Durante migrações, preservar qualquer conhecimento útil contido nele, mas reorganizar esse conteúdo pelos tipos documentais atuais.

Não reproduzir a estrutura antiga em documentos novos.

---

# 16. Frontmatter na prática

Regra: **comece pelo mínimo**. Só adicione metadados opcionais quando eles melhorarem busca, navegação, histórico ou governança de forma concreta.

Núcleo obrigatório: `title`, `version`, `updated`, `status`, `doc_type`, `domain`, `authority`, `source_of_truth` e `rag.index`.

Não preencher automaticamente `author`, `name`, `location`, `path`, `purpose` ou `function`.

## source_of_truth

Use `true` apenas quando a ausência desse documento causaria dúvida sobre qual orientação vigente seguir.

## rag.index

Use `false` para:

- segredo;
- backup;
- arquivo temporário;
- histórico conflitante;
- artefato sem valor semântico;
- índice puramente navegacional que apenas aponta para documentos canônicos.

Não criar pesos ou prioridades no frontmatter enquanto o pipeline de RAG não consumir explicitamente esses campos. Relevância, autoridade e indexação devem ser resolvidas pelo mecanismo real, não por metadado decorativo.

---

# 17. Tags

Usar poucas tags estáveis.

Bom:

```yaml
tags:
  - esxi
  - storage
  - nfs
```

Evitar dezenas de sinônimos.

Tags não substituem `domain`, `doc_type` ou headings.

---

# 18. Links

Preferir wikilinks:

```md
[[Documento]]
[[Documento#Seção]]
```

Linkar quando houver relação útil.

Não linkar todas as ocorrências de todo termo.

---

# 19. Atualização de documento existente

No histórico de versões, sempre inserir a nova entrada **no topo da tabela**, abaixo do cabeçalho.

Quando uma mudança ocorrer:

1. abrir a fonte canônica;
2. confirmar que ainda é o documento correto;
3. atualizar conteúdo;
4. atualizar `updated`;
5. atualizar versão;
6. registrar mudança relevante;
7. revisar links e auxiliares.

Não criar “versão final 2” do mesmo assunto sem necessidade.

---

# 20. Reorganização de legado

Antes de mexer:

- listar tudo;
- ler documentos maiores;
- identificar sobreposição;
- identificar conteúdo único;
- identificar arquivos sensíveis;
- mapear vínculos.

Depois:

1. classificar trechos por responsabilidade;
2. escolher destinos;
3. consolidar verdade vigente;
4. separar histórico;
5. corrigir índice;
6. validar preservação;
7. arquivar o que sobrou.

Nunca apagar primeiro para “limpar”.

---

# 21. Conteúdo temporal

Pergunte:

> Isso ainda será verdade daqui a seis meses?

Se não:

- talvez seja `status`;
- talvez seja `incident`;
- talvez precise ficar fora do documento conceitual.

---

# 22. Segurança

Não registrar em documento indexável:

- senha;
- token;
- chave privada;
- secret;
- credencial;
- material sensível sem necessidade.

Quando um artefato sensível existir no domínio, documentar **sua função e localização lógica**, não seu conteúdo secreto.

---

# 23. Padrão visual

Preservar as boas práticas do framework original:

- clareza > brevidade;
- listas numeradas para etapas;
- hífens para listas abertas;
- tabelas para comparação;
- código em bloco apropriado;
- `NOTE`, `TIP` e `WARNING` quando realmente úteis;
- emojis com moderação.

Não usar decoração para compensar texto impreciso.

---

# 24. Checklist antes de considerar um documento pronto

Antes de fechar, confirme também que qualquer resumo ou conteúdo condensado ainda aponta para sua fonte original e que links importantes deixam claro o tipo de relação.

- [ ] responsabilidade principal clara;
- [ ] frontmatter válido;
- [ ] `doc_type` correto;
- [ ] autoridade correta;
- [ ] source of truth correto;
- [ ] headings específicos;
- [ ] seções compreensíveis isoladamente;
- [ ] links relevantes;
- [ ] validação quando aplicável;
- [ ] versão e data atualizadas;
- [ ] nenhuma duplicação conflitante;
- [ ] nenhum segredo indexável;
- [ ] comportamento RAG definido;
- [ ] versão/ambiente/origem citados no texto quando mudarem o significado.

---

# 25. Checklist antes de considerar um domínio reorganizado

- [ ] índice atualizado;
- [ ] estrutura mínima e coerente;
- [ ] fontes de verdade identificadas;
- [ ] duplicações controladas;
- [ ] legado classificado;
- [ ] documentos históricos não competem com os atuais;
- [ ] links funcionais;
- [ ] nenhum conhecimento importante perdido;
- [ ] documentos adequados para chunking;
- [ ] segurança de indexação revisada;
- [ ] perguntas reais do domínio recuperam primeiro as fontes canônicas esperadas.

---

# 26. Regra prática final

Antes de salvar qualquer documento, pergunte:

> **Se eu abrir um chat novo amanhã e der só este domínio para ele, ele vai entender o que é verdade, como agir e onde procurar?**

Se a resposta for não, o documento ou a estrutura ainda não estão prontos.

---

## 🔗 Ver também

- [[01_Procedimento_de_Preenchimento_do_Modelo|Framework de Engenharia da Knowledge Base]]
- [[03_Modelo_Padrao|Modelo Padrão]]