# AEGIS — Architecture

**AEGIS — Adaptive Engine for Governance and Integrity of Storage**
**Status:** baseline arquitetural do código herdado; direção AEGIS parcialmente definida pelo PO. Revisão estática 2: 2026-12-16, HEAD bebfbecb1ba5e1ca1f57977568f5638036eff897 + alterações locais.
**Authority:** este documento descreve responsabilidades, fronteiras, contratos e decisões duráveis. Código, testes e runtime são a verdade da implementação; NOMOS/Taiga é a verdade do trabalho vivo.

A arquitetura atual é a do NonRAID WebUI reaproveitado. Não confundir nomes de produto desejados com componentes já implementados. Esta revisão considera a árvore de trabalho completa, inclusive alterações modificadas e não rastreadas, e não somente HEAD. Foram inventariados e lidos programaticamente 553 arquivos de código/configuração/documentação relevantes (aprox. 2,96 MB), seguidos de inspeção dirigida dos contratos e fluxos críticos. Isto é uma auditoria arquitetural estática profunda, não uma certificação formal de segurança nem prova dinâmica de todos os caminhos de hardware.

---

## 0. Resumo executivo

AEGIS é uma plataforma de administração de armazenamento Linux. A base existente é um monólito modular TypeScript/Express, com UI React, CLI e uma superfície pública de compartilhamento isolada em outro processo. O backend administrativo é privilegiado e coordena ferramentas nativas do host; não implementa paridade, filesystem ou protocolos de rede em JavaScript.

O objetivo AEGIS é preservar a capacidade NonRAID, acrescentar SnapRAID e gestão de conectividade iSCSI, reutilizando a UI e serviços úteis sem criar uma segunda autoridade sobre discos ou dados. O driver NonRAID e o futuro SnapRAID têm semânticas distintas; não se deve apresentar proteção assíncrona como equivalente à paridade em tempo real.

## 1. Product boundary

### 1.1 Responsabilidades existentes

- Inventário de discos, estado do array, layout, importação, start/stop, paridade, substituição, expansão e shrink.
- Shares sobre discos do array, cache Btrfs, mergerFS, SMB/NFS, usuários/grupos e ACLs.
- Evacuação de discos, movimentação de cache, navegação e operações de arquivos.
- SMART, métricas, histórico, atividade, logs e notificações.
- Gestão Docker/LXC, catálogo Community Applications, backup local/remoto, restore, snapshots de boot, atualização.
- Administração de autenticação, TLS, SSH, Tailscale e Cloudflare; compartilhamento público por links.

### 1.2 Direção AEGIS aprovada, ainda não implementada

- Suportar NonRAID e SnapRAID; mergerFS como agregação de arquivos.
- Gerir targets e sessões iSCSI com ferramentas Linux existentes, validar identidade dos dispositivos e coordenar a inicialização do storage.
- Manter SQLite por enquanto; não introduzir PostgreSQL ou Docker como requisito do backend.
- Deploy nativo systemd; desenvolvimento GitLab, distribuição pública GitHub e configuração privada em repositório separado.
- Não implementar driver de paridade, iniciador iSCSI ou filesystem próprio.

Não há decisão registrada para seleção por pool versus por instalação, schema comum de engines, migração de configuração ou mecanismo definitivo de persistência do target SCST no TrueNAS. Essas decisões exigem análise e aprovação antes da implementação.

## 2. Princípios arquiteturais

**P1 — Uma autoridade por fato.** Kernel/driver responde pelo estado efetivo do array; mount table pelo mount efetivo; configuração pelo desejado; UI apresenta fatos e não inventa saúde.

**P2 — Identidade estável.** Não usar nome transitório /dev/sdX como identidade durável. Revalidar identidade, tamanho, disponibilidade e mounts antes de mutação.

**P3 — Separação entre configuração e execução.** Preparar layout não equivale a iniciar paridade. Preview não deve alterar discos.

**P4 — Preservação de dados.** Operações destrutivas exigem intenção explícita, validação no backend e evidência. Não transformar falha de leitura em autorização para formatar.

**P5 — KISS/YAGNI.** Reutilizar ferramentas Linux e serviços existentes; não introduzir broker, microserviços, banco externo ou abstração genérica sem necessidade concreta.

**P6 — Segurança por fronteira.** Administração privilegiada não deve ser exposta pela superfície pública de arquivos. A autorização pertence ao servidor, não ao React.

**P7 — Configuração operacional explícita.** Defaults legados estão centralizados em config.ts e scripts, mas ainda existem constantes operacionais e referências NonRAID. Não tratá-las como novo contrato AEGIS.

**P8 — Evidência e recuperação.** Não declarar operação concluída antes de verificar resultado no owner real. Não repetir automaticamente mutação de topologia interrompida.

## 3. Visões arquiteturais — Mermaid

### 3.1 C1 — Contexto atual

```mermaid
flowchart LR
    O["Operador"] --> UI["Admin Web / CLI"]
    UI --> API["Backend administrativo"]
    API --> OS["Linux / systemd"]
    API --> NMD["NonRAID driver"]
    OS --> DISK["Discos locais ou apresentados ao Linux"]
    NMD --> DISK
    LAN["Clientes SMB / NFS"] --> SHARE["Shares / mergerFS"]
    SHARE --> DISK
    VIS["Visitante externo"] --> CF["Cloudflare Tunnel"]
    CF --> PUB["Share server"]
    PUB --> SHARE
    PUB -->|"Unix RPC"| API
    API --> REM["rclone / destinos remotos"]
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    classDef host fill:#c8e6c9,stroke:#2e7d32,color:#123b17;
    classDef edge fill:#b3e5fc,stroke:#0277bd,color:#0d2740;
    class API core;
    class OS,NMD,DISK,SHARE host;
    class UI,CF,PUB,REM edge;
```

### 3.2 C2 — Topologia implantável existente

```mermaid
flowchart TB
    subgraph HOST["Host Linux"]
      ADMIN["nonraid-webui.service / root / HTTP 80 ou HTTPS 443"]
      SPA["frontend-dist"]
      DB[("SQLite + JSON / estado privado")]
      RPC["Unix socket /run/nonraid-webui/share-rpc.sock"]
      PUBLIC["nonraid-share-server.service / nonraid-share / 127.0.0.1:8877"]
      PUI["public-share-dist"]
      N["nonraid.service / nmdctl"]
      FS["XFS / Btrfs / mergerFS"]
      DAEMON["SMB / NFS / Docker / LXC / rclone"]
      ADMIN --> SPA
      ADMIN --> DB
      ADMIN --> RPC
      PUBLIC --> RPC
      PUBLIC --> PUI
      ADMIN --> N
      ADMIN --> DAEMON
      N --> FS
      PUBLIC --> FS
    end
    B["Browser admin / CLI"] --> ADMIN
    C["Cloudflare Tunnel"] --> PUBLIC
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    classDef state fill:#fff9c4,stroke:#f9a825,color:#3d3200;
    classDef host fill:#c8e6c9,stroke:#2e7d32,color:#123b17;
    class ADMIN,PUBLIC core;
    class DB,RPC state;
    class N,FS,DAEMON host;
```

### 3.3 C3 — Direção das dependências

```mermaid
flowchart LR
    P["React pages / CLI commands"] --> A["API clients"]
    A --> R["Express routes"]
    R --> S["Domain services"]
    S --> C["Typed clients / appliers"]
    S --> ST["Stores"]
    C --> H["Host tools / kernel / daemons"]
    ST --> D[("JSON / SQLite")]
    W["Background workers"] --> S
    R --> C
    R --> ST
    SH["Shared package"] -.-> P
    SH -.-> S
    SH -.-> PUB["Public share server"]
    classDef ui fill:#b3e5fc,stroke:#0277bd,color:#0d2740;
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    classDef state fill:#fff9c4,stroke:#f9a825,color:#3d3200;
    class P,A ui;
    class R,S,C,W core;
    class ST,D state;
```

As setas diretas de routes para clients/stores são intencionais no desenho: o código atual não é uma Clean Architecture estrita. Há orquestração de domínio dentro de handlers, especialmente array, restore e serviços.

## 4. Componentes e ownership

| Módulo | Responsabilidade | Owner / integração |
|---|---|---|
| backend/src/index.ts | Composition root, workers, HTTP, TLS e startup | Processo administrativo |
| config.ts | Resolução de env/defaults e configuração de processo | Configuração de runtime |
| nmd/ | Contrato NmdClient, implementação real, superblock | nmdctl/nwctl, driver, /proc/nmdcmd |
| routes/array.ts, system/arrayLifecycle.ts | Coordenação de start/stop, import, shrink, reload e mounts | NmdClient + ShareService + containers |
| diskQueue/ | Fila persistente de mudanças de layout | DiskQueueService |
| emptyDisk/, fileMove/ | Planejamento e execução de evacuação | EmptyDiskService / FileMoveService |
| cache/ | Pool Btrfs, replace, mover e agenda | CacheService / CacheMoverService |
| parity/ | Agenda de operações de paridade | ParityScheduler / NmdClient |
| shares/ | Configuração de shares, montagem e exports | ShareService, ShareStore, ShareApplier |
| users/ | Usuários/grupos gerenciados, import e backup | UsersService / Linux / Samba |
| browse/ | Operações de arquivo, busca, upload, download | BrowseService |
| smart/ | Inventário de saúde, atributos e testes | SmartService / smartctl |
| metrics/ | Amostragem, persistência e consultas | MetricsSampler / MetricsService |
| activity/ | Eventos de atividade e watcher | ActivityStore / ActivityWatcher |
| settings/ | Preferências, agendas, notificações | SettingsStore / apprise |
| system/ | Host, serviços, backup, restore, snapshots, shutdown | Linux / systemd |
| docker/ | Containers, storage, planos, updates | Docker client / Docker daemon |
| lxc/ | Containers, snapshots, storage, distros, polling | LxcClient / lxc-* |
| apps/ | Feed e instalação Community Applications | CaFeedStore / AppsService / Docker |
| rclone/ | Remotes, sync, jobs, scheduler | RcloneService / rclone RC |
| auth/ | Admin, sessão, tokens, MFA e step-up | AuthService / AuthStore |
| tls/ | Certificados e metadados | TlsStore / OpenSSL |
| tailscale/, cloudflared/ | Integração de conectividade | Clientes respectivos / serviços host |
| shareLinks/ | Links, quota, revogação, RPC e auditoria | ShareLinkStore / ShareLinkRpcServer |
| update/ | Consulta e aplicação de updates | UpdateScheduler / instalador |
| unraidImport/ | Parsing e importação de configuração legada | Parsers + serviços de destino |

### 4.1 Superfícies de apresentação

Admin SPA: src/App.tsx, pages/, components/, hooks/, state/, selectors/, api/, types/, styles/, i18n/. Rotas Dashboard, Disks, Shares, Browse, Links, Users, Docker, LXC, Apps, History, Settings. AuthGate e onboarding separam acesso inicial da administração. Context providers mantêm estado compartilhado; hooks consultam API; selectors derivam apresentação. Não é fonte de verdade de layout ou paridade.

CLI: cli/src/index.ts, commands/, api/, tui/. Commander e Ink; reutiliza HTTP administrativo, não acessa diretamente o driver. Configuração/sessão e formato de saída são responsabilidades do cliente.

Public SPA: public-share/src, UI própria de unlock, browser, media, editor e upload. Não importar páginas administrativas para esta superfície.

Shared: packages/shared/src — path-sandbox, media-kind, signed-payload, text-file-guard e contratos share-link-rpc. Compartilha regras de fronteira entre processos sem compartilhar o banco privado.

## 5. Modelo de armazenamento existente

```mermaid
flowchart TB
    D["Discos Linux / partições"] --> N["NonRAID / slots P, Q e data"]
    N --> X["Dispositivos nmd / XFS"]
    X --> M["Mounts individuais"]
    M --> U["mergerFS ou bind mount por share"]
    B["Cache Btrfs RAID1"] --> U
    U --> E["SMB / NFS / Browse / Public Links"]
    classDef disk fill:#c8e6c9,stroke:#2e7d32,color:#123b17;
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    class D,X,M,B disk;
    class N,U core;
```

### 5.1 NonRAID

NmdClient é a interface atual, não um contrato multi-engine. RealNmdClient executa binários com execFile, timeouts e buffers; alguns comandos usam /proc/nmdcmd. O status deriva do driver e é normalizado no backend. A descoberta usa lsblk/udevadm e identificadores de disco; contempla partições e verifica mounts. Layout tem slots P=0, Q=29 e data entre eles. O superblock persiste layout; a aplicação não deve inventar layout a partir de nomes de dispositivos.

Import preview lê bytes do superblock em nmd/superblock.ts, sem carregá-lo no kernel. Commit é ação separada e pode recarregar/importar driver. Format usa mkfs.xfs. Não confundir restore de disco desatribuído com restore de backup.

### 5.2 Fila de mudanças de disco

DiskQueueService serializa itens em um processo; tipos incluem add-data, add-parity, add-batch, replace-batch e add-cache-mirror. Persistência JSON por arquivo temporário, fsync, rename e fsync do diretório. Falha na cabeça pausa a fila; não pula para operações posteriores. Retry/clear/remove são ações distintas.

Batch de criação/expansão valida identidade, disponibilidade, slots, tamanho de paridade, saúde e operações pendentes. Expansão exige array persistente saudável. Adição conjunta de paridade nova e data em expansão é recusada. Batch de layout é configuration-only: não inicia array nem paridade. Operações individuais legadas têm caminhos próprios; não presumir que todos os endpoints passem pela mesma fila.

Recovery de item running só observa batch previamente comprometido na fase awaiting-resync, conferindo superblock, estado STARTED e IDs/slots. Não reexecuta mutação interrompida. Falha de reconciliação vira failed. O loop de resync distingue active, pending e paused e limita falhas consecutivas de leitura/pending sem atividade.

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running
    running --> done: resultado verificado
    running --> failed: erro ou interrupção não reconciliável
    failed --> queued: retry explícito
    done --> [*]: retenção de histórico
```

### 5.3 Evacuação e cache

EmptyDiskService planeja a evacuação por share e slots, excluindo destinos que serão removidos. FileMoveService calcula capacidade e distribuição segundo política de alocação, executa movimentação e publica progresso. CacheMover reutiliza o mecanismo. Planejamento e execução têm estado em memória; não presumir journal durável de cada arquivo. CacheService administra Btrfs RAID1 e mount /mnt/cache; cache não é SnapRAID nem paridade do array. O commit de remoção de slots é separado da movimentação. Verificar conteúdo residual e proteção antes de shrink.

### 5.4 Shares e usuários

ShareStore possui configuração desejada; ShareService monta/remonta, amplia shares all-disks, coordena renomeação e remoção de slots; RealShareApplier traduz para mergerFS/bind e configura SMB/NFS. Mounts efetivos pertencem ao Linux. Shares multi-branch usam mergerFS com política derivada da configuração; com cache ativo, cache é o primeiro branch e a criação usa `ff`; `moveonenospc` é configurável. ShareAccessStore mantém acesso desejado; Linux e Samba são autoridades das contas e credenciais efetivas. O intervalo criado pelo app é UID/GID 20000–59999, mas a árvore local também pode adotar contas Unix/Samba não privilegiadas existentes (UID/GID >=1000 e abaixo da faixa gerenciada), preservando a conta host ao remover apenas o acesso SMB. Dados usam a convenção user:users 99:100. Contas/grupos privilegiados são bloqueados para adoção; restore não deve sobrescrever contas do sistema.

### 5.5 Diagnóstico de saúde e proteção

O status bruto do driver e a apresentação derivada são contratos diferentes. `src/selectors/status.ts` usa `isDegraded`, `deriveDegradedReasons`, `isArrayError` e `deriveProtection`. A supressão de contadores obsoletos só ocorre quando health.status é DEGRADED, todos os discos reportados estão DISK_OK, sem erros de I/O, e sync_errors é zero. Isso é uma heurística legada, não prova independente de integridade; lista vazia ou incompleta e inconsistência entre health e discos merecem testes. Estados ERROR: são tratados separadamente. Recon/clear ativos são apresentados como progresso, não como disco a reconectar. A proteção P, Q ou P+Q é derivada separadamente da saúde.

```mermaid
flowchart LR
    RAW["Driver status"] --> SEL["Status selectors"]
    SEL --> H["Health / degraded reasons"]
    SEL --> P["Protection P / Q"]
    H --> D["ArrayHealthDialog / error banner"]
    D --> A["Ação explícita do operador"]
    A --> API["Backend API"]
    API --> RAW
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    class SEL,API core;
```

## 6. Sequências críticas

### 6.1 Start explícito

```mermaid
sequenceDiagram
    autonumber
    actor O as Operador
    participant R as array route
    participant N as NmdClient
    participant S as ShareService
    participant C as Docker/LXC
    O->>R: POST /api/array/start
    R->>N: startArray
    R->>N: reaplicar preferências
    R->>N: montar discos
    R->>S: remontar shares
    R->>N: getStatus
    alt pending e não active/paused
        R->>N: parityCheck CORRECT (ação pendente)
    end
    R->>C: restore/autostart
    R-->>O: resultado ou erro
```

Mounts e preferências incluem caminhos best-effort. Um erro HTTP não implica rollback de efeitos anteriores. A UI deve consultar estado real após falha.

### 6.2 Stop

```mermaid
sequenceDiagram
    autonumber
    actor O as Operador
    participant R as array route
    participant S as Shares
    participant N as NmdClient
    participant C as Containers
    O->>R: POST /api/array/stop
    R->>S: unmountAll
    R->>N: unmount disks
    alt busy e stopContainers autorizado
        R->>C: stop necessário
        R->>N: retry unmount
    end
    R->>N: stopArray
    alt falha
        R->>C: restaurar containers parados
        R-->>O: erro
    else sucesso
        R-->>O: stopped
    end
```

### 6.3 Startup e shutdown

Composition root cria serviços e schedulers, lê auth/TLS (corrupção fatal), inicia RPC, verifica frontend, inicia recuperação de fila e métricas, reaplica preferências, remonta cache/shares e tenta recuperar array não iniciado. Há dependências de ordem que devem ser revisitadas para iSCSI; recuperação da fila é disparada assincronamente.

```mermaid
sequenceDiagram
    participant SD as systemd
    participant N as nonraid.service
    participant A as Admin backend
    participant S as Shares
    SD->>N: boot / import / start
    SD->>A: start after nonraid
    A->>A: stores / workers / RPC
    A->>S: remount
    alt restart somente backend
        SD->>A: SIGTERM
        A->>A: manter mounts
    else shutdown host
        SD->>A: SIGTERM
        A->>S: unmountAll com timeout
        SD->>N: ExecStop
    end
```

KillMode=process preserva processos mergerFS em restart administrativo. Shutdown hook consulta systemctl is-system-running; assume shutdown em resposta inconclusiva, timeout de 15 s. A unidade NonRAID externa possui seu próprio ciclo de stop; não duplicar.

### 6.4 Compartilhamento público

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitante
    participant P as Share server
    participant R as Unix RPC
    participant D as ShareLinkStore
    participant F as Filesystem
    V->>P: link token / operação
    P->>R: resolveShareForOp
    R->>D: consultar link e restrições
    D-->>R: registro permitido
    R-->>P: campos operacionais
    opt senha exigida
        P->>R: unlockShare
        R->>D: verificar segredo
        P-->>V: cookie assinado
    end
    P->>P: modo / sandbox / limites
    opt upload
        P->>R: reservar quota
    end
    P->>F: I/O autorizado
    P->>R: registrar acesso / ajustar quota
    P-->>V: resultado
```

## 7. API e contratos

Express 4, prefixo /api, JSON e endpoints de streaming/progresso. Auth routes e assets têm montagem anterior ao gate geral; handlers de auth aplicam suas próprias verificações. Demais routers são montados após requireAuth. Read-only token aceita GET/HEAD/OPTIONS; isso é uma política por verbo, não prova de ausência de side effects em GET. Erros de domínio usam HttpError em partes do código e respostas explícitas nos handlers. API.md é referência detalhada a confrontar com implementação.

| Família | Operações representativas |
|---|---|
| /status, /system, /metrics | estado, telemetria, histórico |
| /array | start, stop, import preview/commit, shrink, persist-layout, reload-driver |
| /disks | available, add/replace/restore/format/mount/unassign, SMART, benchmark, empty/remove |
| /disk-queue | status, batch, replace-batch, parity, data, cache-mirror, retry, clear |
| /parity, /cache | ação de paridade, setup/replace, mover |
| /shares, /users, /groups | configuração, acesso e contas |
| /browse | list/search/read/write/upload/download/bulk |
| /share-links | criação, atualização, revogação e atividade |
| /docker, /lxc, /apps | workloads, storage e catálogo |
| /rclone, /system/backup | remotes, jobs, backup e restore |
| /auth, /tls, /ssh | identidade, certificados e acesso administrativo |
| /tailscale, /cloudflared, /services, /settings, /update | configuração e operações host |

Não há evidência de OpenAPI gerado, versionamento público /v1 ou contrato de compatibilidade AEGIS formalizado. Tipos frontend/backend/CLI duplicados devem ser mantidos coerentes; shared já é usado para alguns contratos.

## 8. Persistência e configuração

### 8.1 Owners

| Estado | Persistência / autoridade |
|---|---|
| Layout e paridade | superblock e driver NonRAID |
| Mounts / devices | kernel, udev e mount table |
| Preferências | settings.json |
| Fila de discos | disk-queue.json |
| Shares e acesso | shares.json, share-access.json |
| Atividade | activity.json |
| Admin, sessão e tokens | auth.json |
| TLS | tls.json e arquivos PEM |
| Feed CA | ca-feed.json |
| Import pendente / export usuários | JSON próprios |
| Métricas | metrics.db (SQLite WAL) |
| Links públicos e audit | SQLite privado do backend |
| Remotes / jobs | rclone.conf + rclone-sync-jobs.json |
| Contas / Samba | Linux passwd/group/shadow e passdb.tdb |
| Credenciais de serviço | arquivos privados específicos, não UI nem Git |

Config.ts resolve env sobre defaults; settings persistidas podem alterar comportamento de runtime. Em produção WorkingDirectory=/var/lib/nonraid-webui, com estado de aplicação sob esse diretório. Não mover automaticamente JSON para SQLite: a consolidação ainda não foi aprovada.

### 8.2 Modelo lógico SQLite

```mermaid
erDiagram
    SAMPLES {
        integer ts
        string metric
        string key
        real value
    }
    SHARE_LINK {
        string id
        string token_hash
        string root_path
        string mode
    }
    SHARE_LINK_ACCESS_LOG {
        string share_id
        integer ts
    }
    SHARE_LINK ||--o{ SHARE_LINK_ACCESS_LOG : records
```

Diagrama lógico parcial, não DDL. metrics/db.ts cria samples(ts,metric,key,value), índices (metric,key,ts) e (ts), WAL. ShareLinks/store.ts possui share_link e share_link_access_log; quota e revogação são verificadas no owner. Não há banco central único nem relação entre os dois bancos. Métricas padrão 60 s, retenção 30 dias; métricas live são separadas. blockIo.ts e hooks/selectors de I/O e rede integram a árvore local atual.

### 8.3 Backup, restore e recuperação

O catálogo em system/backupCatalog.ts é a fonte comum para backup e seleção de restore. Categorias: array, sharing, appConfig, adminAccount, activityHistory, graphHistory, remoteBackup, lxc, users e appdata opcional. Formato .nrb (tar/gzip, opcionalmente OpenSSL AES-256-CBC/PBKDF2); .tar.gz legado é reconhecido. A extensão não indica criptografia. Backup de boot disk por streaming é distinto de backup de configuração e de paridade.

Restore usa staging temporário e preview de membros/categorias antes de commit; restauração de superblock é restrita a array considerado vazio. Contas gerenciadas são recriadas, não substituem passwd/shadow integralmente. Admin account é categoria independente. Rclone e scheduler reutilizam o catálogo. Não há garantia de snapshot consistente de todos os arquivos: verificar SQLite WAL, concorrência e restauração integral. O catálogo atual não inclui explicitamente DB/chave de links públicos, TLS ou fila de discos; não prometer recuperação desses estados. Revisar validação de membros e links de arquivos tar, extração privilegiada e autenticidade criptográfica antes de declarar restore seguro para arquivos não confiáveis.

```mermaid
flowchart LR
    C["Backup catalog"] --> B["Local / download / remote backup"]
    B --> F["Archive"]
    F --> S["Staging / decrypt"]
    S --> P["Preview / category selection"]
    P --> G{"Explicit commit"}
    G --> R["Restore selected state"]
    R --> V["Reconcile / verify"]
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    class C,P,G,R core;
```

## 9. Segurança e trust boundaries

Admin backend executa como root para raw disk, mounts, contas e serviços. Uma vulnerabilidade nessa superfície tem impacto de host. AuthService suporta sessão, token, TOTP, passkeys, backup codes e step-up em ações selecionadas. TLS nativo e proxy configurável; código atual cai para HTTP se material TLS não puder ser lido. `trust proxy` só é ativado por configuração, mas há um risco concreto de fail-open: quando um endereço de proxy configurado não pode ser resolvido no boot, `index.ts` registra o erro e passa a confiar em qualquer hop (`app.set('trust proxy', true)`). Como forwarded host/proto/IP influenciam cookies, WebAuthn e IP do request, isto deve ser tratado como risco arquitetural real, não apenas detalhe operacional. Revisar política antes de exposição externa.

Share server é processo separado, usuário nonraid-share, grupo suplementar users, NoNewPrivileges e PrivateTmp, loopback 8877. RPC NDJSON em Unix socket com diretório 0750 e socket 0660, root/grupo dedicado. Backend mantém DB e password hash; share server recebe campos necessários por link, não lista global. Token aleatório, hash SHA-256, senha opcional scrypt, cookie de unlock assinado, modos read-only/upload-only/editable, quota atômica, streaming e allowlist de media. Path sandbox compartilhado protege traversal/symlink escape nas rotas normais.

**Limite importante:** isolamento do DB não equivale a isolamento completo dos dados. O processo público tem acesso Linux aos arquivos concedidos ao grupo users; comprometimento arbitrário do processo pode contornar verificações de rota. A afirmação de isolamento deve ser limitada ao que permissões e RPC realmente garantem. Verificar acesso de rede local, trusted proxy, permissões reais e proteção de segredos em staging. Não afirmar segurança absoluta com base em comentários.

## 10. Observabilidade, workers e consistência

| Worker | Responsabilidade |
|---|---|
| ActivityWatcher | observar mudanças passivas e saúde |
| ParityScheduler | agenda de paridade |
| MetricsSampler | coleta periódica |
| BackupScheduler | backup configurado |
| CacheMoverScheduler | mover cache |
| RcloneSyncScheduler | sync remoto |
| DockerUpdateScheduler | consulta de updates |
| UpdateScheduler | releases do produto |
| LXC stats poller | estatísticas de containers |
| CaFeedStore | cache do catálogo |

Timers locais ao processo, não scheduler distribuído. A fila de discos possui persistência explícita; não estender essa garantia a todos os jobs. Activity log e journal systemd são complementares, não um journal transacional global. Não há evidência de lock global único entre todas as mutações de topologia; rotas diretas e workers devem ser analisados antes de introduzir outro engine. Verificar restart, concorrência, idempotência e reconciliação em testes.

## 11. Build, instalação e delivery

Seis unidades de build: packages/shared, backend, frontend raiz, cli, share-server e public-share. React 19, Vite 8, TypeScript, Express 4, better-sqlite3, Commander/Ink. Lockfiles por pacote; backend usa dependência local shared. Instalador tools/install-webui.sh instala dependências Linux, Node, mergerFS, driver externo qvr/nonraid, nmdctl, unidades systemd, configura serviços e faz build/stage. Possui passos selecionáveis de update, snapshot de boot opcional e logs. Defaults legados: kernel alvo 6.12, /opt/nonraid-webui, /usr/src/nonraid, /var/lib/nonraid-webui. Não executar instalador como simples teste em DEV ou PROD.

```mermaid
flowchart LR
    SRC["Source + lockfiles"] --> SH["Build shared"]
    SH --> B["Backend / CLI / Share server"]
    SRC --> U["Admin / public SPA"]
    B --> ST["Stage /opt/nonraid-webui"]
    U --> ST
    ST --> SD["systemd"]
    OS["Linux packages / driver"] --> SD
    STATE[("Persistent state")] --> SD
    classDef core fill:#ffccbc,stroke:#bf360c,color:#3e1608;
    classDef state fill:#fff9c4,stroke:#f9a825,color:#3d3200;
    class B,ST,SD core;
    class STATE state;
```

### 11.1 Direção de delivery AEGIS

GitLab CI/CD, runners separados, staging antes de produção, artefato vinculado ao SHA, gates de teste e E2E, publicação GitHub e deploy nativo. Reutilizar experiência REACH/NOMOS, não copiar sua topologia Docker. Não há .gitlab-ci.yml AEGIS na árvore inspecionada; staging, release contract, rollback e política de update precisam ser definidos. Atualizador legado referencia upstream NonRAID: impedir publicação/atualização contra repositório errado. Preservar licença e atribuições do código herdado; LICENSE deve ser revisado antes de publicação.

## 12. Direção de evolução — iSCSI e SnapRAID

```mermaid
flowchart TB
    T["Targets iSCSI / storage externo"] --> I["Linux open-iscsi"]
    L["Discos locais"] --> V["Inventário e identidade"]
    I --> V
    V --> N["NonRAID"]
    V --> S["SnapRAID"]
    N --> M["Filesystems / mergerFS"]
    S --> M
    M --> E["Shares e serviços existentes"]
    A["AEGIS backend"] --> I
    A --> V
    A --> N
    A --> S
    classDef future fill:#d1c4e9,stroke:#512da8,color:#24133f;
    class I,V,S future;
```

Este é um desenho conceitual de direção, não uma estrutura de classes aprovada. Não existe implementação SnapRAID nem gestão de sessões via `iscsiadm` nos componentes da aplicação inspecionados. Há, porém, um teste operacional de boot (`tools/tests/boot-safety.sh`) que exige `open-iscsi.service`/`iscsid.service` habilitados e ordena o serviço NonRAID depois da rede/iSCSI; isso é integração de lifecycle do host, não um componente AEGIS de descoberta, login, persistência ou reconciliação de targets. Discos iSCSI já apresentados ao Linux podem ser vistos como block devices pelo código existente; isso não equivale a gestão de sessão iSCSI.

Ordem desejada: carregar configuração de targets, conectar, aguardar udev, conferir identidade e tamanho, reconciliar dispositivos requeridos, iniciar engine, montar filesystems, montar shares e liberar serviços dependentes. Em falha, não iniciar operação destrutiva nem confundir disco ausente com disco novo. Definir quem controla boot antes de modificar unidades existentes; não manter dois mecanismos concorrentes.

NonRAID: proteção pelo driver, operações de rebuild/clear e restrições de layout. SnapRAID: paridade assíncrona, sync/scrub e recuperação vinculada ao último estado sincronizado. Expor status e risco próprios de cada engine; não impor enum NmdStatusResponse ao SnapRAID sem análise. Btrfs por disco é direção considerada para checksums, não implementação atual do array. Cache Btrfs existente é outro domínio.

## 13. Testes e validação

Root package.json: npm test (Vitest), lint (oxlint), build (tsc + Vite), test:boot-safety, test:all. Testes encontrados: `src/selectors/ioActivity.test.ts`, `src/selectors/status.test.ts`, `backend/test/blockIo.test.ts`, dois testes em `packages/shared/src` e `tools/tests/boot-safety.sh`. Isso é cobertura automatizada pequena diante da superfície arquitetural: não há suites equivalentes para lifecycle completo, fila persistente/batches, evacuação, shares/ACL, auth, restore, RPC público, Docker/LXC ou rotas administrativas. Nesta auditoria foi tentada a execução do baseline, mas o checkout DEV não possui dependências Node instaladas (`vitest: not found`); portanto nenhuma alegação de testes verdes ou build validado é feita aqui.

Prioridades de validação futura: identidade de disco, array degradado, paridade pendente/pausada, mudança de layout interrompida, concorrência, mount busy, reboot, cache, perda de sessão iSCSI, restore, fronteira pública e upgrade/rollback. Staging isolado deve usar discos descartáveis ou simulação controlada. Não rodar boot-safety em produção sem revisar efeitos.

### 13.1 Regressões herdadas de array degradado

O plano legado de QA foi consolidado aqui; seu histórico original permanece no Git (514b182, docs/degraded-array-qa-plan.md). Os resultados abaixo são relatos históricos de 2026-08-11, não testes executados no AEGIS nesta revisão.

| Cenário | Evidência herdada / requisito de regressão |
|---|---|
| Q ausente e contadores obsoletos | Baseline saudável não deve gerar falso DEGRADED; validar lista de discos completa. |
| Unassign/restore/start | Contador missing obsoleto com discos OK; reload limpou contador; selector foi corrigido. |
| Disco ausente/desatribuído | Add para slot vazio; replace recusado; progresso de rebuild não é falha de reconexão. |
| Mesmo disco no mesmo slot | ERROR:TOO_MANY_MISSING_DISKS observado; reload recuperou; causa no driver não confirmada. |
| Paridade divergente | Razão e ação corretiva exibidas; contador pode zerar ao iniciar resync, não prova correção. |
| Múltiplas razões | Exibição independente confirmada; resync pode alterar contador de outra razão. |
| DISK_OK com erros I/O | Fixture encontrou falso saudável; filtro passou a exigir errors=0. |
| Replace real, wrong disk, P/Q rebuild, clear | Cobertura live incompleta; não declarar aprovados. |

O teste atual src/selectors/status.test.ts cobre cinco casos de deriveProtection, não os seis fixtures históricos descartados. Preservar como requisito de regressão: fixtures determinísticos de saúde, motivos, contadores inconsistentes, reconstrução e transições. Validar UI e API em staging isolado, com dispositivos descartáveis identificados e autorização explícita. Não usar ocupação reportada por df para inferir offsets físicos livres; não induzir corrupção em produção. Nenhuma autorização destrutiva do projeto upstream se transfere ao AEGIS. Resultados devem registrar SHA, versão do driver, fixture, esperado/observado e limitações; trabalho vivo no NOMOS.

### 13.2 Contrato operacional de boot e risco de teste dependente do host

`tools/tests/boot-safety.sh` não é teste unitário portável: consulta unidades systemd reais, exige serviços `iscsid.service`/`open-iscsi.service` habilitados, o override `nonraid-start-safe.sh`, nós persistidos em `/var/lib/iscsi/nodes`, e lê `/proc/nmdstat`. A rotina de teste de ausência de dispositivos copia o script de safe-start do host e substitui operações de kernel por stubs; a intenção é não tocar no array real, mas isso não elimina dependências de ambiente. **Achado adicional:** o teste exige `map_count == 6` no arquivo `/etc/nonraid/start-safe-map.tsv`, apesar de também proibir listas hardcoded de seis discos no script. Logo, o teste ainda codifica a topologia do equipamento legado e pode falhar em um AEGIS com quantidade diferente de discos. Não reutilizar o teste como gate genérico sem parametrização e isolamento; o script `/usr/local/sbin/nonraid-start-safe.sh` não faz parte da árvore inspecionada e seu comportamento integral não foi auditado aqui.

## 14. Divergências e decisões em aberto

- A base permanece fortemente acoplada ao NonRAID (tipos, rotas, nomes, instalador, lifecycle). Multi-engine não é feature entregue.
- Operações de topologia continuam distribuídas entre fila e rotas. `DiskQueueService.isBusy()` fornece lock consultivo para alguns caminhos, mas não existe mutex/transação global demonstrada cobrindo todas as mutações de array, paridade, cache, shrink, import e reload; concorrência entre superfícies permanece risco real.
- A fila de discos agora é durável e reconcilia somente operações interrompidas em `awaiting-resync`; jobs de evacuação/movimentação continuam essencialmente em memória. Não generalizar a garantia de recovery da fila para o restante do sistema.
- Batch create/expand é configuration-only e batch replacement é limitado por tolerância de paridade; ambos dependem de revalidação de identidade/estado imediatamente antes da mutação. Esses caminhos são novos na árvore local e carecem de testes automatizados dedicados.
- Startup recovery assíncrono e múltiplos owners de lifecycle exigem revisão de ordem antes de qualquer iSCSI.
- Boot-safety contém expectativa fixa de seis mapeamentos iSCSI/NonRAID, dependência do estado real do host e de script externo ao checkout; não é um gate portável para topologias AEGIS.
- TLS inválido cai para HTTP; trusted-proxy irresolvível cai para confiança em qualquer hop; backend root e acesso filesystem do share-server exigem threat review.
- Persistência mista JSON/SQLite e estados em memória; não presumir recuperação transacional universal.
- A adoção de usuários/grupos Unix existentes amplia a fronteira com identidade do host; as heurísticas de segurança estão em código e precisam de regressão específica para evitar adoção/remoção indevida.
- CI/CD AEGIS, staging, rebranding e atualização upstream não concluídos.
- Escopo futuro de Docker/LXC/Apps e serviços auxiliares deve ser decidido pelo PO, não removido por conveniência.

## 15. Referências canônicas no repositório

README.md; REQUIREMENTS.md; backend/API.md; SHARE-SERVER-SAFETY.md; backend/src/index.ts; config.ts; nmd/client.ts e realClient.ts; routes/array.ts; diskQueue/service.ts; system/shutdownHook.ts; shares/service.ts; shareLinks/rpcServer.ts e store.ts; metrics/db.ts; share-server/src/index.ts; auth/middleware.ts; src/App.tsx; package.json e lockfiles; tools/install-webui.sh e tools/systemd/.

Referências de estilo: REACH docs/architecture.md (GitLab projeto 26, main) e NOMOS docs/architecture.md (checkout DEV). Este documento não importa a arquitetura desses produtos para AEGIS.

A gestão do desenvolvimento utiliza NOMOS; consultar Runbook.md para transporte e regras de identidade vigentes; NOMOS não é dependência de runtime do AEGIS. Runbook.md é a referência operacional, não este documento.
