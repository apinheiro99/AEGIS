# AEGIS — Auditoria independente e registro de decisões

Data: 2026-12-21. Branch de trabalho: `audit/aegis-system-2026-12-21`, criada de `main` no commit `55a6127`. **Status: em andamento; não é aceite de sprint nem autorização para release.** A documentação da Knowledge Base é mantida em branch separada `docs/aegis-knowledge-base`.

## 1. Fontes de verdade e escopo efetivamente inspecionado

- `docs/architecture.md`, `README.md`, `REQUIREMENTS.md`, `package.json`, `.gitlab-ci.yml`.
- Código e estrutura `backend/src`, `src`, `public`, `tools/ci`, `tools/systemd`, `tools/tests`; scripts `public-surface.mjs`, `publish-github.sh`, `deploy-prod.sh`, `reuse-validation.sh`.
- Estrutura do repositório privado separada e inventariada sem ler valores de credenciais.
- GitLab MCP: pipelines recentes da main, incluindo #1404 (success), #1400 (failed), #1397 (skipped), #1393 (success), #1388 (failed).
- **Não inspecionado ainda:** evidência de snapshot ESXi, execução de E2E visual no staging, publicação externa real, logs dos jobs de produção, inventário de cards da Sprint 198. Não presumir que essas etapas estejam funcionando.

## 2. Achados reproduzíveis

| ID | Severidade | Evidência | Consequência | Ação proposta (não executada) |
|---|---|---|---|---|
| A-01 | Alta | `docs/architecture.md` declara revisão de 2026-12-16 no HEAD antigo `bebfbec`, enquanto main auditada é `55a6127` | Documento não atesta o código atual | Atualizar após cotejar módulos, testes e gates |
| A-02 | Alta | `package.json` declara `name: nonraid-webui`; `REQUIREMENTS.md` apresenta produto herdado; `tools/systemd/nonraid-webui.service`, `tools/install-webui.sh` e caminhos persistentes ainda têm nomes legados | Branding e contratos operacionais misturados | Plano de migração compatível, separado de simples renomeação visual |
| A-03 | Alta | `tools/ci/publish-github.sh` atualiza `main` externa via `git push --force-with-lease` | Pode reescrever histórico externo dentro da condição de lease | PO decidir política de publicação/fast-forward |
| A-04 | Alta | `tools/ci/public-surface.mjs` varre arquivos Git rastreados; não artefatos, logs ou segredos de runtime | Gate não certifica toda superfície de publicação | Definir verificação de artefato distribuível e isolamento de secrets |
| A-05 | Média | `.gitlab-ci.yml` define gates por nomes de jobs e stages, sem nomenclatura A/B/C; E2E existente é `tools/ci/e2e-staging.mjs` | Gates A/B/C visuais ainda não comprovados | Desenhar gates sem duplicar testes existentes |
| A-06 | Média | Nenhum arquivo Playwright foi localizado na busca superficial do checkout; `public/favicon.png` e `public/favicon.svg` coexistem | Ausência de baseline visual verificada; origem do PNG ainda não certificada | Inspecionar assets e instalar teste visual somente após aprovação |
| A-07 | Média | `backend/src/unraidImport`, `src/components/settings/ImportUnraidWizard.tsx`, `src/api/unraidImportApi.ts` e `src/types/unraidImportApi.ts` | Importação legada é funcionalidade distinta de marca AEGIS | PO decidir manter compatibilidade de importação ou descontinuar |
| A-08 | Média | `src` é frontend React e `backend/src` é backend Express; `tools` agrupa instalação, CI, systemd e testes | Pastas não são por si só código órfão; reorganização cega pode quebrar deploy | Medir dependências e definir organização mínima antes de mover |
| A-09 | Alta | GitLab main #1404 verde, mas histórico recente inclui #1400 e #1388 falhos | Verde isolado não demonstra confiabilidade longitudinal | Investigar falhas e jobs efetivamente executados |
| A-10 | Alta | Pipeline main depende de staging, E2E, tag, publicação GitHub opcional e produção opcional | Verde não prova publicação e produção se jobs condicionais não executarem | Matriz de evidência por gate, variável e job |

## 3. Contratos atuais versus proposta de evolução

**Implementado no código/configuração:** SPA React, backend Express, NonRAID e `nmdctl`, scripts CI, pacote, staging, E2E via script Node, tag, publicação opcional e deploy opcional. A presença de scripts não certifica execução bem-sucedida em host real.

**Proposto, não demonstrado como entregue:** SnapRAID, control plane iSCSI, MCP AEGIS, provisionamento/reversão automatizada de snapshot ESXi, Playwright E2E e comparações visuais de screenshots, gates A/B/C como contratos formais.

**Não confundir nomes:** `NonRAID` é nome técnico do mecanismo herdado que continua previsto como engine; `Unraid` aparece também em função de importação legada. Eliminar a marca antiga da UI não equivale a apagar protocolos, formatos, compatibilidade ou obrigações de atribuição GPL. `README.md` declara explicitamente origem GPL-2.0; manter avisos legais.

## 4. Proposta de gates — pendente de decisão de projeto

- **Gate A, validação sem hardware:** lint, typecheck, build, unitários, testes de contrato, scanner de superfície pública, integridade do pacote.
- **Gate B, staging real e isolado:** deploy de artefato, preparo seguro de fixture/snapshot autorizado, E2E de fluxos de armazenamento em VM descartável, recuperação e idempotência.
- **Gate C, regressão visual:** Playwright em viewport e ambiente fixos, screenshots versionadas como baseline, comparação com tolerâncias aprovadas, revisão explícita de alterações visuais.

A política de snapshots (revert antes de cada execução ou só em condições específicas), credenciais de vSphere, descarte de estado, escopo dos testes destrutivos, tolerância de diffs e armazenamento das imagens são **decisões do PO**. Nenhum script de snapshot foi criado.

## 5. Backlog de validação obrigatória

1. Abrir jobs do pipeline #1404 e verificar quais gates realmente executaram; analisar falhas #1400 e #1388.
2. Confrontar `architecture.md` seção a seção com serviços, rotas, stores, migrations, testes e deploy; corrigir somente afirmações verificadas.
3. Inventariar todos os nomes/arquivos legados e classificar: marca visual, nome técnico obrigatório, contrato de persistência, compatibilidade de importação, aviso legal.
4. Investigar a origem e o uso efetivo de `public/favicon.png`, `public/favicon.svg` e imagens de screenshot; remover apenas após prova de não uso e aprovação quando afetar UX.
5. Verificar pipeline de publicação: rastreabilidade tag→SHA→artefato→staging→GitHub→produção.
6. Obter cards/aceites reais da Sprint 198 antes de declarar conclusão.
7. Definir o contrato MCP read-only/read-write, controle de autorização e vínculo entre KB e SHA; sem conceder poderes de mutação por documentação.
8. Capturar baseline de screenshots apenas com ambiente estável e credenciais autorizadas.

## 6. Regras para a próxima sessão

- Ler este documento, `docs/architecture.md`, o código atual e a Knowledge Base antes de propor alterações.
- Preservar a separação: branch de auditoria para análise/correções técnicas; branch docs para KB; não misturar nem publicar sem autorização.
- Nenhum push, merge, tag, fechamento de sprint ou operação de storage/ESXi sem aprovação específica.
- Cada achado novo deve incluir arquivo/linha, estado real, teste/evidência, impacto, decisão do PO e status de correção.
- Quando um achado for resolvido, registrar commit, testes e resultado; nunca apagar histórico de problemas.
