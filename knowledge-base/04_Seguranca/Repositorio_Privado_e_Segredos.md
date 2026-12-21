---
title: "Repositório privado e gestão de segredos"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: security
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Repositório privado e gestão de segredos

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Revisão de código e inventário sanitizado. |

## Limite de publicação
O AEGIS possui um repositório **separado e privado**, que mantém credenciais de deploy, chaves SSH, configuração de publicação e autenticação de staging. Nenhum conteúdo, caminho de host real, valor de variável, segredo ou credencial desse repositório deve ser copiado para o repositório público ou Knowledge Base.

## Inventário sanitizado
- Credenciais de staging usadas pelos testes E2E; entregues ao job autorizado em tempo de execução.
- Identidades SSH distintas para deploy em staging, deploy em produção e publicação no repositório externo.
- Configuração privada de publicação externa.
- Preferências locais do editor sem relevância operacional para release.

## Contrato de segurança
A configuração pública .gitlab-ci.yml consome variáveis protegidas do GitLab. A origem de cada segredo deve permanecer no GitLab CI/CD ou no armazenamento privado aprovado; **nunca** ser incorporada ao pacote público. Verificar acesso mínimo, proteção de branches e rotação por procedimento operacional. O script tools/ci/public-surface.mjs varre **arquivos rastreados** no Git público, mas não certifica artefatos gerados, logs, variáveis de runtime ou repositório privado.

## Risco de publicação
tools/ci/publish-github.sh usa push --force-with-lease para atualizar main do GitHub a partir do SHA testado. Embora use lease, isso é atualização potencialmente não fast-forward e requer governança explícita. A publicação depende de AEGIS_PUBLISH_GITHUB e credenciais protegidas. Não executar esse script fora da esteira nem usar REACH para contornar permissões do GitLab MCP.

## Fontes e limite da auditoria
Estrutura e nomes de arquivos do repositório privado foram inspecionados **sem abrir valores de credenciais**. Configuração pública e scripts de CI foram lidos. Não houve verificação do conteúdo secreto nem teste de conexão de produção.
