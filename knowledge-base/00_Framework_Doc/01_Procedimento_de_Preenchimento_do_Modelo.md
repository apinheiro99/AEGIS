---
title: Framework de Engenharia da Knowledge Base
alias: Framework da KB
version: 2.8.0
updated: 2026-12-20
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: true
rag:
  index: true
---

# 🧠 Framework de Engenharia da Knowledge Base

> [!NOTE]
> Este diretório é a **constituição da Knowledge Base**. Um humano ou agente que nunca tenha visto a base deve conseguir ler apenas os arquivos de `00_Framework_Doc` e entender como analisar, criar, reorganizar, manter e indexar qualquer domínio da KB sem depender de outro domínio como exemplo.

## Aplicação deste framework à engenharia multiprojeto

Esta Knowledge Base também pode ser usada como **norma operacional executável**: seu objetivo é permitir que um agente aplique padrões de engenharia a um projeto novo ou audite um projeto existente sem depender de conversas anteriores. Nesse uso, a KB descreve **o padrão desejado**, não a fotografia do repositório que a hospeda. O GitLab MCP hospeda o padrão de CI/CD e testes; outros projetos podem hospedar KBs com outros domínios.

Para cada padrão, apresentar: **invariantes obrigatórios**, condições de aplicabilidade, procedimento passo a passo, código ou fonte real reutilizável, variáveis/segredos a configurar, testes de aceitação, troubleshooting e fontes verificadas. Distinguir **norma**, **exemplo comprovado**, **proposta ainda não implementada** e **estado transitório**. Os agentes devem inspecionar código/CI/infra do projeto de destino antes de adaptar; não copiar IPs, segredos ou topologias. Preferir KISS/YAGNI e registrar exceções justificadas.

**Entrada normativa do domínio CI/CD:** [[../ci-cd/Padrao_Engenharia_CI_CD_MultiProjeto|Padrão de engenharia multiprojeto]]. Para implementar uma esteira, seguir o [[../ci-cd/Runbook_Esteira_CI_CD|Runbook]]; para escrever documentação, começar por este framework; os demais documentos são consultados sob demanda. O RAG fornece literatura de fundamentação; a KB fornece procedimentos e critérios auditáveis.

## 📘 Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 2.8.0 | 2026-12-20 | Ponto de entrada de CI/CD passa a ser o runbook |
| 2.7.0 | 2026-12-05 | Índices passam a ser criados somente quando a complexidade do domínio justificar navegação própria |
| 2.6.0 | 2026-12-05 | Remoção de metadados RAG não comprovadamente consumidos e simplificação final do template |
| 2.5.0 | 2026-12-05 | Contexto mínimo no fluxo de leitura, numeração restrita à estrutura e legado 1.x reduzido a referência |
| 2.4.0 | 2026-12-05 | Relações semânticas explícitas, contexto sob demanda, separação entre conhecimento durável e estado transitório e rastreabilidade até a fonte |
| 2.3.0 | 2026-12-05 | Frontmatter simplificado: núcleo obrigatório mínimo e campos opcionais somente quando agregarem valor |
| 2.2.0 | 2026-12-05 | Histórico de versões padronizado em ordem decrescente, com a versão mais recente no topo |
| 2.1.0 | 2026-12-05 | Revisão baseada em literatura: findability, aplicabilidade contextual e validação de recuperação, preservando KISS/YAGNI |
| 2.0.0 | 2026-12-05 | Evolução para framework completo de engenharia de conhecimento, governança e RAG |
| 1.0–1.3 | 2025-11-02 a 2026-05-03 | Padrão original de estrutura, frontmatter, visual e modelo universal de 13 seções |

---

# 1. Missão da Knowledge Base

A Knowledge Base não é uma coleção de arquivos Markdown. Ela é um **sistema de conhecimento técnico versionado**.

O framework existe para garantir que o conhecimento permaneça:

- compreensível por humanos;
- navegável no Obsidian;
- reutilizável por agentes;
- recuperável com precisão por RAG;
- fácil de manter;
- explícito sobre autoridade, vigência e histórico;
- resistente à duplicação, ambiguidade e obsolescência.

A regra central é:

> **Cada informação importante deve ter um lugar lógico, uma função documental clara e uma autoridade conhecida.**

---

# 2. Fluxo de leitura para humanos e agentes

Antes de alterar um domínio da KB:

1. Ler este arquivo canônico.
2. Consultar [[02_Guia_Preenchimento|Guia de Preenchimento]] apenas quando precisar de orientação prática.
3. Consultar [[03_Modelo_Padrao|Modelo Padrão]] apenas ao criar ou refatorar documentos.
4. Inspecionar o domínio que será trabalhado na profundidade necessária para a mudança.
5. Identificar fontes de verdade, duplicações, histórico e conteúdo sensível relevantes.
6. Só então modificar.

Aplicar **contexto mínimo primeiro**: não carregar documentação sem relação com a tarefa. Este framework deve ser suficiente para descobrir o padrão sem depender de outro domínio como exemplo.

---

# 3. Princípios de engenharia de conhecimento

## 3.1 SRP documental

Aplicar **Single Responsibility Principle** também à documentação.

Um documento deve possuir uma responsabilidade principal.

Bom:

- arquitetura de storage;
- procedimento de mount NFS;
- troubleshooting de certificado;
- referência de comandos;
- incidente de indisponibilidade;
- decisão arquitetural.

Ruim:

- storage + certificados + troubleshooting + comandos + histórico no mesmo arquivo sem separação semântica.

O tamanho do arquivo não é o critério principal. **Responsabilidade é.**

## 3.2 Fonte de verdade explícita

Para cada assunto relevante deve ser possível identificar rapidamente o documento que representa a verdade vigente.

Pergunta obrigatória:

> **Qual documento deve vencer quando dois trechos parecem responder a mesma pergunta?**

A resposta deve estar clara nos metadados e na organização.

## 3.3 Conhecimento vigente separado de histórico

Instrução antiga não deve competir com instrução atual.

Conteúdo histórico pode e deve ser preservado quando possuir valor, mas precisa estar marcado como histórico, deprecated ou archived.

## 3.4 Duplicação controlada

Duplicação funcional é aceitável quando cada documento tem função diferente.

Exemplo correto:

- procedure: execução completa;
- checklist: resumo operacional;
- reference: comandos;
- troubleshooting: recuperação de falhas.

Exemplo incorreto:

- quatro arquivos independentes contendo versões ligeiramente diferentes do mesmo procedimento.

## 3.5 Seções semanticamente autocontidas

Uma seção recuperada isoladamente por RAG deve continuar compreensível.

Evitar:

- “execute o comando acima”;
- “isso corrige o problema”;
- “como explicado anteriormente”;
- “use o valor abaixo”.

Preferir:

- “Para validar o mount NFS no ESXi, execute…”;
- “Após mover o locker para NVMe, valide…”;
- “Este procedimento corrige a remontagem automática do datastore NFS após boot.”

## 3.6 Navegação explícita

Criar índice quando o domínio tiver conteúdo suficiente para precisar de navegação própria. Domínios pequenos podem permanecer sem índice.

O índice deve indicar:

- o que existe;
- onde está a fonte principal;
- ordem de leitura;
- atalhos por necessidade;
- documentação histórica;
- referências e troubleshooting.

## 3.7 KISS e YAGNI

Não criar:

- metadado que ninguém usa;
- subpastas vazias;
- taxonomia excessiva;
- documentos artificiais;
- abstrações que não resolvem problema real.

A estrutura existe para melhorar **manutenção, recuperação e compreensão**.

## 3.8 Relações semânticas explícitas

Links devem representar uma relação útil, não mera coocorrência. Sempre que possível, o texto ao redor do link deve deixar claro o vínculo: **depende de**, **configura**, **substitui**, **diagnostica**, **implementa**, **afeta** ou **explica**.

Um link não transforma automaticamente a relação em fato. Relações inferidas por agente ou ferramenta são hipóteses até serem confirmadas por conteúdo confiável.

## 3.9 Contexto sob demanda

A KB deve permitir começar pequeno e aprofundar só quando necessário:

1. índice ou mapa mínimo;
2. documento canônico relevante;
3. detalhes auxiliares, históricos ou referências apenas sob demanda.

Não carregar todo o domínio quando uma fatia pequena resolve a pergunta.

## 3.10 Conhecimento durável vs. estado transitório

Conhecimento permanente pertence à KB. Conversa, progresso momentâneo, rascunho operacional e estado passageiro não devem virar documentação canônica sem necessidade.

Quando algo transitório gerar aprendizado durável, mover apenas o aprendizado consolidado para `concept`, `procedure`, `troubleshooting`, `decision` ou `incident`.

---

# 4. Modelo mental da KB

A organização conceitual é:

```text
Knowledge Base
└── Domínio
    ├── Índice
    ├── Conhecimento canônico
    ├── Conhecimento operacional
    ├── Decisões e histórico
    └── Referências auxiliares
```

## 4.1 Índice

Mapa de navegação do domínio.

## 4.2 Conhecimento canônico

Arquitetura, conceitos e procedimentos vigentes.

## 4.3 Conhecimento operacional

Procedures, troubleshooting, checklists e references.

## 4.4 Decisões e histórico

Decisions, incidents, status antigos e conteúdo substituído.

## 4.5 Referências auxiliares

Artefatos ou arquivos de apoio que não devem competir com a documentação principal.

---

# 5. Frontmatter

O frontmatter deve ser **mínimo e útil**. Não duplicar no YAML informação que o próprio arquivo, caminho ou conteúdo já tornam óbvia.

## Núcleo obrigatório

Todo documento Markdown ativo deve conter no mínimo:

```yaml
---
title: Título completo
version: X.Y.Z
updated: YYYY-MM-DD
status: active | draft | review | deprecated | archived
doc_type: concept | procedure | troubleshooting | reference | checklist | decision | incident | status | index | standard
domain: dominio-principal
authority: canonical | supporting | historical
source_of_truth: true | false
rag:
  index: true | false
---
```

## Campos opcionais

Adicionar somente quando houver uso real:

```yaml
alias: Nome curto
tags:
  - tag1
  - tag2
created: YYYY-MM-DD
supersedes: Documento_anterior.md
scope:
  - assunto 1
```

Não exigir `author`, `name`, `location`, `path`, `purpose` ou `function` por padrão. Eles só devem existir se resolverem uma necessidade concreta que não esteja clara pelo próprio documento.

---

# 6. Significado dos campos

Campos não listados aqui como obrigatórios são opcionais e devem seguir KISS/YAGNI.

## title

Título completo, humano e descritivo.

## version

Versão semântica do documento.

## alias / tags / created / scope

Campos opcionais úteis quando melhorarem navegação, busca ou contexto histórico. Tags devem ser poucas e estáveis; alias deve existir apenas quando facilitar links ou descoberta.

## updated

Data da última mudança relevante. Obrigatório.

## supersedes

Opcional. Use quando um documento substituir explicitamente outro.

## status

- `active`: vigente;
- `draft`: em construção;
- `review`: aguardando validação;
- `deprecated`: substituído, mas preservado;
- `archived`: histórico sem uso operacional atual.

## doc_type

Classifica a função documental.

## domain

Domínio técnico principal.

## authority

- `canonical`: documento autoritativo;
- `supporting`: documento auxiliar;
- `historical`: documento preservado como histórico.

## source_of_truth

Marca a fonte operacional vigente do assunto.

Usar `true` com parcimônia.

## rag.index

Controla participação no corpus de recuperação.

Documentos de navegação, como índices, **não precisam ser indexados por padrão** quando apenas apontam para conteúdo canônico; isso evita poluir resultados com páginas que ajudam a navegar, mas não são a resposta final.

## scope

Lista curta dos assuntos realmente cobertos.

---

# 7. Tipos de documento

## concept

Explica fundamentos, arquitetura, componentes e funcionamento.

Pergunta principal:

> **O que é isso e como funciona?**

## procedure

Descreve uma execução reproduzível.

Pergunta:

> **Como faço isso?**

## troubleshooting

Organiza diagnóstico e correção.

Pergunta:

> **Deu errado. Como diagnosticar e resolver?**

## reference

Consulta rápida de comandos, parâmetros, paths, APIs, portas ou valores.

Pergunta:

> **Qual é o comando, sintaxe ou valor?**

## checklist

Resumo curto para conferência.

Pergunta:

> **O que preciso verificar?**

## decision

Registra contexto, decisão, alternativas e consequências.

Pergunta:

> **Por que fizemos desse jeito?**

## incident

Registra um evento real, causa e resolução.

Pergunta:

> **O que aconteceu e o que aprendemos?**

## status

Representa estado transitório.

Pergunta:

> **Em que estado está agora?**

## index

Mapa do domínio.

## standard

Documento normativo que governa outros documentos.

---

# 8. Hierarquia de autoridade

Quando documentos semanticamente semelhantes coexistirem, a ordem de confiança é:

1. `canonical + source_of_truth: true`
2. `canonical`
3. `supporting`
4. `historical`

Regra absoluta:

> **Não pode haver duas fontes de verdade ativas e conflitantes para o mesmo assunto.**

Ao substituir um documento:

1. criar ou atualizar o sucessor;
2. validar que ele contém a informação necessária;
3. marcar o anterior como `deprecated` ou `archived`;
4. mudar sua autoridade para `historical`;
5. registrar relação de substituição;
6. usar `rag.index: false` quando o legado puder confundir a recuperação.

---

# 9. Estrutura recomendada de um domínio

Estrutura de referência:

```text
XX_Dominio/
├── 00_Index_Dominio.md
├── 01_Arquitetura/
├── 02_Diagnostico/
├── 03_Configuracao/
├── 04_Operacao/
├── 05_Troubleshooting/
├── 06_Reference/
├── 07_Decisions/
├── 08_Incidents/
└── 99_Archive/
```

Isso **não é obrigatório**.

Domínios pequenos devem permanecer pequenos.

A semântica é mais importante que a numeração.

---

# 10. Índice de domínio

Quando o domínio precisar de navegação própria, usar um `00_Index_*.md`. Não criar índice apenas para cumprir estrutura.

O índice deve conter, quando aplicável:

1. descrição do domínio;
2. escopo;
3. árvore resumida;
4. ordem de leitura;
5. mapa dos documentos canônicos;
6. atalhos por necessidade;
7. troubleshooting;
8. referências;
9. conteúdo histórico relevante.

O índice orienta. **Não replica documentos.**

Se o índice não contiver conhecimento único, preferir `rag.index: false` ou prioridade baixa. O RAG deve privilegiar documentos-destino, não páginas de navegação.

---

# 11. Estrutura interna por tipo

A versão 1.x exigia uma estrutura universal de 13 itens. Isso serviu para padronizar a KB inicial, mas a partir da v2.0 a estrutura passa a ser **orientada ao tipo documental**.

A estrutura de 13 seções da versão 1.x é legado. Durante migração, preservar conhecimento útil, mas não reproduzir esse formato em documentos novos.

## 11.1 Concept

```text
Objetivo
Definição
Arquitetura / funcionamento
Componentes
Relações
Limitações
Validação conceitual quando aplicável
Ver também
Histórico
```

## 11.2 Procedure

```text
Objetivo
Pré-requisitos
Estado inicial esperado
Procedimento
Validação
Rollback / recuperação
Riscos
Ver também
Histórico
```

## 11.3 Troubleshooting

```text
Sintoma
Impacto
Causa provável
Diagnóstico
Solução
Validação
Prevenção
Ver também
Histórico
```

## 11.4 Reference

```text
Escopo
Tabela / comandos / sintaxe
Notas críticas
Links para documentos explicativos
Histórico
```

## 11.5 Checklist

```text
Objetivo
Checklist
Resultado esperado
Link para procedimento canônico
```

## 11.6 Decision

```text
Contexto
Problema
Decisão
Alternativas consideradas
Justificativa
Consequências
Estado
Links relacionados
```

## 11.7 Incident

```text
Data
Impacto
Sintomas
Linha do tempo quando necessária
Causa raiz
Correção
Validação
Prevenção
Documentos atualizados
```

---

# 12. Regras de escrita para humanos e RAG

## 12.1 Headings devem carregar significado

Evitar:

`## Validação`

Preferir:

`## Validar se os datastores NFS remontaram após o boot`

## 12.2 Contexto local

Cada seção deve nomear o objeto ou sistema sobre o qual fala.

## 12.3 Informação explícita

Não depender da posição visual para estabelecer significado.

## 12.4 Uma ideia principal por seção

Uma seção pode ser longa, desde que trate de um único assunto coerente.

## 12.5 Evitar megadocumentos multifuncionais

Dividir quando houver responsabilidades diferentes.

Não dividir apenas porque o arquivo ficou grande.

## 12.6 Preservar relações

Wikilinks devem conectar relações úteis:

- concept → procedure;
- procedure → reference;
- troubleshooting → procedure;
- incident → procedure ou decision atualizado;
- index → documentos do domínio.

---

# 13. Chunking para RAG

A fronteira preferencial de chunk é o heading Markdown.

Um bom chunk possui:

- heading específico;
- assunto claro;
- contexto local;
- conteúdo suficiente para responder uma pergunta;
- pouca dependência de seções anteriores;
- ausência de assuntos paralelos.

Quando uma seção acumular assuntos diferentes, subdividir semanticamente.

Não estabelecer tamanho arbitrário em caracteres ou tokens sem evidência de necessidade.

Após reorganizações relevantes, validar com algumas perguntas reais do domínio se os primeiros resultados apontam para as fontes canônicas esperadas. Não é necessário criar uma bateria formal de métricas quando um teste simples de recuperação já responde à dúvida.

---

# 14. Duplicação e competição no RAG

A recuperação piora quando vários documentos parecem igualmente corretos.

Portanto:

- procedure contém execução completa;
- checklist resume;
- reference concentra sintaxe;
- troubleshooting trata falhas;
- incident registra evento passado;
- decision registra motivo.

Documentos auxiliares devem apontar para a fonte canônica.

Quando um resumo, checklist, índice ou agente condensar informação, deve ser possível chegar novamente ao documento-fonte. **Contexto comprimido não substitui evidência original.**

**Não copiar um procedimento inteiro para um checklist ou reference.**

---

# 15. Conhecimento temporal

Informações temporais devem ser classificadas.

Exemplos:

- “estado atual do host” → `status`;
- “falha ocorrida em 12/08/2026” → `incident`;
- “arquitetura vigente” → `concept` + canonical;
- “procedimento atual” → `procedure` + source_of_truth.

Evitar misturar estado transitório dentro de documento conceitual permanente.

---

# 16. Decisões arquiteturais

Decisões importantes devem sobreviver ao chat, ticket ou incidente que as originou.

Criar documento `decision` quando for importante preservar:

- contexto;
- alternativas;
- justificativa;
- consequências.

O objetivo é permitir responder futuramente:

> **Por que isso foi feito assim?**

---

# 17. Incidentes e aprendizado operacional

Incidente não é apenas log.

Quando um incidente revelar conhecimento reutilizável:

1. registrar o incidente;
2. corrigir o procedure ou troubleshooting canônico;
3. registrar prevenção;
4. criar links entre os documentos.

Assim o RAG aprende a solução vigente sem depender de recuperar o incidente histórico.

---

# 18. Segurança e indexação

Por padrão, não indexar:

- private keys;
- senhas;
- tokens;
- secrets;
- backups;
- dumps brutos;
- arquivos temporários;
- binários;
- artefatos criptográficos sem valor semântico;
- documentos históricos que possam competir com instruções atuais.

Certificados públicos, configs e artefatos auxiliares só entram no corpus quando possuírem utilidade semântica real.

---

# 19. Conteúdo legado

Nunca apagar conteúdo legado automaticamente só porque está bagunçado.

Fluxo correto:

1. inventariar;
2. ler;
3. identificar informação única;
4. identificar duplicação;
5. separar atual de histórico;
6. classificar responsabilidades;
7. criar ou atualizar destinos corretos;
8. validar preservação;
9. só então arquivar ou remover redundância.

---

# 20. Processo completo de reorganização de uma pasta

## Fase 1 — Descoberta

- listar arquivos;
- ler conteúdo relevante;
- identificar documentos mistos;
- identificar anexos;
- identificar artefatos não textuais;
- identificar documentos antigos ou duplicados.

## Fase 2 — Classificação

Para cada conteúdo, determinar:

- assunto;
- `doc_type`;
- autoridade;
- temporalidade;
- indexabilidade;
- relação com outros documentos.

## Fase 3 — Projeto

Definir a **menor estrutura suficiente** para representar o domínio.

## Fase 4 — Refatoração

- separar responsabilidades;
- consolidar duplicações;
- preservar conhecimento;
- corrigir links;
- criar ou atualizar índice;
- classificar histórico.

## Fase 5 — Validação

Confirmar:

- nenhuma informação importante perdida;
- links coerentes;
- somente uma fonte de verdade por assunto;
- históricos claramente identificados;
- conteúdo atual separado de legado;
- headings adequados para chunking;
- conteúdo sensível fora do RAG;
- algumas perguntas reais recuperam primeiro o documento canônico esperado.

---

# 21. Manutenção contínua

Quando uma mudança operacional acontecer:

1. localizar a fonte de verdade;
2. atualizá-la;
3. atualizar `updated`;
4. versionar;
5. registrar mudança relevante no histórico;
6. revisar documentos auxiliares;
7. atualizar índice se a arquitetura mudou.

Preferir atualizar o documento existente quando isso preservar corretamente sua responsabilidade.

A manutenção deve ser **dirigida por mudança real**: mudança de sistema, procedimento, decisão ou incidente relevante. Não criar revisão periódica, owner extra ou processo burocrático sem necessidade observada.

---

# 22. Versionamento semântico

## Ordem do histórico de versões

Sempre registrar o histórico em **ordem decrescente**, com a versão mais recente no topo. O objetivo é permitir identificar imediatamente o estado vigente e as mudanças mais recentes sem percorrer toda a tabela.

## PATCH

Correção sem mudança de significado estrutural.

Exemplos:

- typo;
- correção de comando;
- ajuste de clareza.

## MINOR

Novo conteúdo compatível.

Exemplos:

- novo cenário;
- nova seção;
- ampliação de procedimento.

## MAJOR

Mudança de contrato ou interpretação.

Exemplos:

- nova taxonomia;
- mudança de autoridade;
- reorganização estrutural incompatível.

---

# 23. Nomenclatura

Preferir nomes estáveis e descritivos.

Bom:

- `Storage_Architecture.md`
- `NFS_Remount_Automatico.md`
- `Certificate_Cleanup.md`

Evitar:

- `Notas.md`
- `Novo.md`
- `Final2.md`
- `Coisas_importantes.md`

Usar numeração para **ordenar categorias estruturais** quando a ordem tiver significado, por exemplo `01_Arquitetura/`, `02_Diagnostico/` e `00_Index_ESXI.md`. Não numerar arquivos internos apenas para controlar posição visual.

---

# 24. Links internos

Preferir wikilinks Obsidian:

```md
[[Documento]]
[[Documento#Seção específica]]
```

Links representam relações semânticas úteis.

Não criar links apenas por ornamentação.

---

# 25. Padrão visual

A versão 1.x estabeleceu uso consistente de Markdown, emojis, listas, tabelas e callouts. Esse princípio permanece.

Regras:

- clareza > decoração;
- emoji é opcional, não semântico;
- listas numeradas para sequência;
- hífens para enumeração;
- tabelas quando comparação realmente ajuda;
- `> [!NOTE]` para contexto;
- `> [!TIP]` para recomendação;
- `> [!WARNING]` para risco;
- código em blocos com linguagem indicada.

Visual nunca deve substituir contexto textual.

---

# 26. Critério de qualidade de um domínio

Um domínio está bem estruturado quando alguém novo consegue responder, sem contexto externo:

1. O que é este sistema?
2. Como está organizado?
3. Onde está a verdade vigente?
4. Como executar operações principais?
5. Como diagnosticar problemas?
6. Onde consultar comandos?
7. Por que decisões importantes foram tomadas?
8. O que é atual e o que é histórico?
9. Quais documentos o RAG deve priorizar?
10. O que não deve ser indexado?

---

# 27. Regra de operação para agentes

Um agente que trabalhe na KB deve:

- ler antes de escrever;
- identificar quem precisa usar a informação e qual tarefa ou pergunta ela deve resolver;
- não inferir conteúdo que não está nos documentos;
- preservar informação útil;
- não apagar legado antes de validar migração;
- não criar arquitetura desnecessária;
- não transformar resumo em fonte de verdade;
- registrar autoridade;
- manter links e tornar explícito o significado das relações importantes;
- diferenciar relação documentada de relação apenas inferida;
- usar contexto mínimo primeiro e aprofundar sob demanda;
- preservar caminho até a fonte original quando resumir ou condensar conteúdo;
- validar o resultado após alterações;
- quando versão, ambiente ou origem da informação alterarem o significado, registrar esse contexto no próprio texto; não criar metadado novo apenas por formalidade;
- tratar este framework como contrato canônico.

Se houver conflito entre um domínio antigo e este framework, **o domínio deve ser gradualmente migrado para o framework**, preservando o conhecimento técnico correto.

---

# 28. Regra final

A KB deve permitir responder rapidamente:

> **Onde está a verdade atual?**

> **Como eu executo ou diagnostico isso?**

> **Por que isso foi decidido assim?**

Se a estrutura não ajuda a responder essas três perguntas, ela precisa ser simplificada ou refatorada.

---

## 🔗 Ver também

- [[02_Guia_Preenchimento|Guia prático de aplicação]]
- [[03_Modelo_Padrao|Modelo padrão para novos documentos]]