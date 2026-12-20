---
title: "Identidade, autenticação e fronteiras"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: security
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Identidade, autenticação e fronteiras

## Histórico de versões

| Versão | Data | Mudança |
|---|---|---|
| 1.0.0 | 2026-12-20 | Inventário inicial baseado em código e configuração; limites de validação explícitos. |

## Implementado
Auth administrativo: sessão, tokens, MFA TOTP, passkeys, recovery codes e step-up em ações selecionadas. Backend tem privilégios de host; share-server público é processo separado e comunica via socket Unix com backend. Contratos compartilhados de path-sandbox e RPC em packages/shared/.

## Riscos e limites
- A separação do banco privado não implica isolamento integral de arquivos que o processo público consegue ler pelo sistema operacional.
- A revisão de arquitetura de 2026-12-16 relatou fallback perigoso de trust proxy quando hostname não resolve; **revalidar no HEAD antes de afirmar que ainda existe**.
- O mesmo documento registrou fallback TLS para HTTP; confirmar política no código atual antes de exposição externa.
- Nunca colocar chaves, tokens, usuários reais ou segredos em documentação.
- Testar permissões Linux/Samba e isolamento da superfície pública em staging.

## Fontes
backend/src/auth/, shareLinks/, tls/, users/, packages/shared/, share-server/, docs/architecture.md §9.
