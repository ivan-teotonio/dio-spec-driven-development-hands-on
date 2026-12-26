# ARCHITECTURE · Game Copilot

> Arquitetura e componentes do sistema. Escopo e decisões em [SCOPE.md](./SCOPE.md).
> Stack: TypeScript strict · Vitest · OpenWiki (OKF v0.2) · OpenCode + Skills do Matt Pocock como processo de desenvolvimento.

## 1. Visão geral

```mermaid
flowchart TD
    subgraph Sim ["Playthrough (simulação do jogo)"]
        PR["playthrough-runner<br/>lê a fita do jogo e publica com game"]
    end

    subgraph Broker ["EMQX 5 — podman compose (sem credenciais)"]
        B["MQTT broker<br/>tópicos game/# · QoS 1"]
    end

    EB["MqttEventBus = contrato EventBusService<br/>publish → ClientProxy.emit · subscribe ← @EventPattern('game/#')"]

    subgraph Consumers ["Consumidores"]
        PP["PlayerProfiler<br/>regras · determinístico"]
        PA["ProgressionAdvisor<br/>regras · determinístico"]
        WA["WorldAdvisor<br/>Python · LLM · processo separado"]
    end

    subgraph KB ["Base de conhecimento — camada única por jogo"]
        W["openwiki/<game-slug>/ (OKF v0.2)<br/>frontmatter = dado · prosa = texto"]
        L["knowledge-loader + GameRegistry<br/>schema/mapper por jogo → índice canônico"]
        GD["GameDefinition / ProfileConfig<br/>por jogo"]
    end

    subgraph Out ["Saída"]
        UI["console-ui<br/>assina game/recommendations"]
    end

    PR --> EB
    EB -->|publish| B
    B -->|@EventPattern 'game/#'| EB
    EB -->|"telemetria + game"| PP
    EB -->|"telemetria + profile_changed + game"| PA
    EB -->|"profile_changed + game"| WA
    W --> L
    L --> GD
    GD -->|"KnowledgeIndex + ProfileConfig"| PP
    GD -->|"KnowledgeIndex + regras"| PA
    W -->|"openwiki_search / openwiki_read<br/>escopo openwiki/<game>/"| WA
    PP -->|"publica game/profile_changed"| EB
    PA -->|"publica game/recommendations"| EB
    WA -->|"publica game/recommendations"| EB
    EB --> UI
```

Princípios:

- **Um só contrato de evento** governa os consumidores — a spec define o evento (`{ type, game, sessionId, ts, data }`); o transporte é substituível sem tocar nas regras.
- **Motor único, definições por jogo**: o mesmo `PlayerProfiler`/`ProgressionAdvisor` atende todos os jogos; `GameDefinition`/`ProfileConfig` trazem os dados e regras de cada jogo, sem `if (game === ...)`.
- **Determinismo onde importa**: profiler e progression advisor são agregação/regras (testáveis, instantâneos).
- **A wiki é a única fonte de conhecimento**: o frontmatter OKF de cada `openwiki/<game-slug>/` alimenta o motor através do schema/mapper do jogo; a prosa alimenta a leitura rica. Não existe `graph.ts` paralelo (impossível haver drift entre as camadas).

## 2. Componentes do sistema

### 2.1 `playthrough-runner` (a "fita" do jogo)

- Lê uma fita JSON (`src/game/fitas/<game-slug>/<perfil>.json`) com `"game"` no topo, `sessionId`, e entradas com `delayMs`, `topic` e `data`; publica cada entrada no `EventBus` com o `game` da fita e o `ts` acumulado da sessão, respeitando `delayMs ÷ speed`. Cada publicação é drenada antes da próxima para preservar a ordem observável.
- Representa o "jogo rodando" — no mundo real, seria o componente que captura a telemetria da tela de jogo (fora de escopo).
- Fitas oficiais de **Super Mario World**: `casual.json`, `completionist.json`, `speedrunner.json` (movidas com conteúdo inalterado); **Hollow Knight**: `casual.json`, `completionist.json`, `speedrunner.json` (`src/game/fitas/hollow-knight/`), cobrindo gating, preparo para boss e próximo objetivo. O comando `npm run demo -- jogo=<slug> fita=<perfil> speed=<n>` tem default `jogo=super-mario-world`, preservando `npm run demo -- fita=casual` (§6).

### 2.2 `event-bus` (a seam do sistema)

- **Contrato abstrato `EventBusService`**: `publish(event)` (o tópico é `event.type`), `subscribe(topic, handler)` e `drain(): Promise<void>`, tipados por evento. É o que os consumidores injetam.
- **`MqttEventBus`**: única implementação de runtime, resolvida por `EventBusModule` via `useClass`. `publish` usa `ClientProxy.emit` com `MqttRecordBuilder.setQoS(1)`; `deliver` entrega as mensagens recebidas pela ponte `@EventPattern("game/#", { qos: 1 })`; `drain` espera os acks e um curto silêncio (timeout 2s) antes do `app.close()`.
- **Double de teste**: `tests/helpers/event-bus-double.ts` implementa o mesmo contrato de forma síncrona. Não existe transporte in-memory no runtime — a CI roda sem broker.
- Detalhes e alternativas em [ADR-0001](./docs/adr/0001-mqtt-emqx.md).

### 2.3 `player-profiler` (determinístico)

- Assina a telemetria, mantém o estado do jogador indexado por `(game, sessionId)` e **publica `game/profile_changed`** (com o `game` da sessão) quando a inferência muda.
- Perfis globais: `casual`, `completionist`, `speedrunner`. Os **sinais e thresholds** vêm do `ProfileConfig` que a `GameDefinition` do jogo fornece; o inferidor é o mesmo para todos os jogos. Sinais (todos derivados dos eventos + timestamps):

| Perfil | Sinais de inferência |
|---|---|
| `casual` | Poucas áreas visitadas; níveis concluídos sem secret exits; longos intervalos entre eventos; `inventory_opened` frequente (consulta mais do que coleta) |
| `completionist` | Dragon Coins e secret exits frequentes; `inventory_opened` para inspecionar; revisita áreas; coleta power-ups variados |
| `speedrunner` | Deltas curtos `level_started → level_completed`; direto ao castelo/objetivo; quase nenhum desvio nem secret exit; volume alto de eventos por minuto |

- `ProfileConfig` preserva os thresholds de SMW (bootstrap 5; mediana < 60 s sem saídas não normais = `speedrunner`; ≥ 2 segredos ou ≥ 4 coletas = `completionist`) e define os do Hollow Knight (bootstrap 5; mediana de `level_completed.durationMs` < 180 s e zero `item_acquired`/áreas laterais = `speedrunner`; ≥ 2 opcionais ou ≥ 4 coletas com `item_acquired` + `inventory_opened(reason=collect)` = `completionist`; resto `casual`).
- A inferência é **agregação com regras declaradas** (thresholds simples, ordenados por força do sinal) — o perfil não é decidido por LLM.

### 2.4 `progression-advisor` (determinístico)

- Assina telemetria + `game/profile_changed`, resolve a `GameDefinition` pelo `game` do evento (default `super-mario-world`; slug desconhecido é ignorado com log, sem publicação) e publica em `game/recommendations` com o `game` da sessão.
- O motor é genérico (prioridade **gating > preparo para boss > próximo objetivo**, no máximo 1 recomendação por gatilho, dedupe da última mensagem e evidência por jogo); a `GameDefinition` configura regras, área inicial, áreas ignoradas, contexto de `recommended-for` e estratégia de evidência.
- Regras por jogo:
  - **Super Mario World** (comportamento preservado): gating do loop da Forest of Illusion aponta a saída secreta; `boss_engaged` em castelo sugere o power-up com `"castelos"`; próximo objetivo é a primeira área por `order` sem o boss derrotado (pulando `star-road`); evidências em `openwiki/super-mario-world/...` (`power-ups/` mantido).
  - **Hollow Knight**: gating em área com `prerequisites` não adquiridos recomenda o item faltante e sua página (`openwiki/hollow-knight/items/...`, *momento da demo*: `crystal-peak` sem `lumafly-lantern`); preparo em `boss_engaged` recomenda item com `recommended-for` compatível com o contexto (boss/level/área); próximo objetivo é a primeira área por `order` cujo boss principal ainda não foi derrotado.
- O motor não ramifica por slug de jogo: toda particularidade mora na `GameDefinition`; `observeWorld` rastreia `item_acquired` além de área, nível, saída e boss.

### 2.5 `world-advisor` (agente Python, fora do caminho determinístico)

- Processo separado em `agents/world-advisor/`, conectado ao mesmo EMQX. Assina **somente** `game/profile_changed` — telemetria não dispara o agente.
- Lê o `game` do evento (ausente = `super-mario-world`) e faz retrieval da prosa da wiki via MCP stdio (`openwiki mcp --host opencode`) no **escopo/prefixo `openwiki/<game>/`**: `openwiki_search` e `openwiki_read` de até `WORLD_ADVISOR_MAX_PAGES` páginas/seções; páginas fora do prefixo do jogo são filtradas antes da leitura.
- `AdviceModel` usa LangChain/`ChatOpenAI` sobre OpenRouter (`google/gemma-4-31b-it` por default) com structured output Pydantic (`message` + `wikiPage`) e prompt em pt-BR que menciona o jogo da sessão.
- Publica `game/recommendations` com `source: "world-advisor"`, `game` do evento, `evidence.wikiPage` **exatamente igual** a uma página lida no retrieval (e dentro do prefixo do jogo) e `events: ["game/profile_changed"]`. Página inventada/fora do prefixo, jogo desconhecido/sem páginas, retrieval/LLM falhando ou perfil repetido na sessão (dedupe em memória por `(game, sessionId, profile)`) → **não publica** (falha fechada, no máximo um retry).
- As regras de `PlayerProfiler` e `ProgressionAdvisor` não conhecem LLM, MCP nem o agente: o contrato de eventos (com `game`) é a única interface entre eles.

### 2.6 `knowledge-loader` + `openwiki/` (a camada de conhecimento)

- **`openwiki/`**: a base de conhecimento dos **jogos**, no formato **OKF v0.2** (markdown com frontmatter estruturado + evidências), commitada no repo e **organizada por título do jogo** (`openwiki/<game-slug>/` — ex.: `super-mario-world/`, `hollow-knight/`). Jogo novo = pasta nova com `schema.md`, páginas de entidade e fontes. A wiki tem 61 páginas de entidade em 2 jogos (39 de `super-mario-world` e 22 de `hollow-knight`). Gerada/curada a partir de detonados (autoria com OpenCode + OpenWiki — offline, pré-gravação). **A wiki contém apenas conhecimento de jogo** — a documentação do projeto vive nos docs da raiz (`SCOPE.md`, `ARCHITECTURE.md`, `AGENTS.md`).
- Exemplo de página de nível:

```markdown
---
type: level
id: forest-of-illusion-4
name: Forest of Illusion 4
area: forest-of-illusion
kind: main
exits:
  - kind: normal
    goes-to: forest-of-illusion-3
  - kind: secret
    goes-to: forest-secret-area
    requirement: keyhole
prerequisites: [forest-of-illusion-2]
rewards: [dragon-coin]
boss: false
---
Atrás do bloco "!" há uma keyhole escondida...
```

- **`knowledge-loader` + `GameRegistry`**: no boot, descobre todos os diretórios `openwiki/*/` com `schema.md`, valida cada página pelo manifesto/schema do jogo (fail fast: jogo inválido derruba o boot) e monta `GameRegistry` (`slug → KnowledgeIndex`). O índice canônico usa `KnowledgeItem`/`items`, `KnowledgeArea.prerequisites`, `KnowledgeBoss.level` e evidência por entidade; o mapper de SMW preserva o frontmatter no disco (`type: power-up`, `castle`, diretório `power-ups/`) e os caminhos de evidência `openwiki/super-mario-world/...`.
- **`schema.md` por jogo**: a spec do conhecimento daquele jogo (`area`, `level`, `item`, `boss`; SMW também `switch-palace`/`power-up`). O mesmo manifesto alimenta o loader e o `npm run check:wiki`, que valida todos os jogos descobertos.
- **Hollow Knight**: `openwiki/hollow-knight/` tem `schema.md`, `world-map.md`, `areas/`, `levels/`, `items/` e `bosses/` (sem `switch-palace` nem página `gate` separada — gates em `area.prerequisites`); ids em inglês kebab-case, prosa pt-BR e `sources` obrigatórias.
- **`openwiki visualize`** gera o grafo interativo do mundo — material do slide.

### 2.7 `console-ui`

- Assina `game/recommendations` e imprime formatado, marcando origem, jogo, perfil e evidência; o cabeçalho da recomendação exibe o `game` da sessão (ex.: `ProgressionAdvisor · hollow-knight (perfil: casual)`), seguido do texto e da página da wiki:

```text
[12,4s] area_entered  forest-of-illusion
  ▸ ProgressionAdvisor · super-mario-world (perfil: casual)
    Você está dando voltas na Forest of Illusion. A saída para o próximo mundo
    é o secret exit da Forest of Illusion 4.
    Procure a keyhole atrás do bloco "!" — leve a Cape Feather para atravessar
    a área alta sem tomar dano.
```

### 2.8 Infra (MQTT)

- **`compose.yaml`**: `emqx/emqx:5`, somente a porta `1883:1883`, healthcheck via `emqx_ctl status`. Sem usuário, senha ou dashboard exposto; conexões anônimas.
- **`npm run broker:up` / `broker:down`**: `podman compose up -d` / `down` (scripts npm); `npm run demo` sobe o broker automaticamente.
- **`src/infrastructure/mqtt/mqtt-config.ts`**: `MQTT_URL` (padrão `mqtt://127.0.0.1:1883`, sobreponível por env), opções do microserviço (`subscribeOptions.qos = 1`, graceful shutdown).
- **`src/infrastructure/mqtt/broker.ts`**: espera a porta abrir, inicia o observador `mqttx sub -t 'game/#'` (devDependency `mqttx-cli`) e **só libera a publicação depois do `Subscribed to game/#`**; o CLI é lento para iniciar e sem essa sincronização a fita passaria antes da subscrição.
- **`npm start`**: microserviço MQTT puro (`NestFactory.createMicroservice`), sem adapter HTTP; exige broker já rodando.
- **Payload no broker**: envelope Nest `{ pattern, data: { type, game, sessionId, ts, data } }` — o consumidor vê apenas o envelope interno.

### 2.9 Multi-jogo: mesmo motor, definições por jogo

- **Identidade do jogo no envelope**: todo evento carrega `game` (slug do título). O campo é aditivo; ausente equivale a `super-mario-world`. Eventos derivados (`game/profile_changed`, `game/recommendations`) propagam o `game` da sessão. Em runtime, `game` não registrado no `GameRegistry` é ignorado com log, sem publicar perfil nem recomendação (falha fechada, o processo permanece de pé). O estado de sessão de profiler e advisor é indexado por `(game, sessionId)`.
- **Telemetria canônica compartilhada**: os 5 tópicos atuais (`area_entered`, `level_started`, `level_completed`, `inventory_opened`, `boss_engaged`) + `game/telemetry/item_acquired` (`{ item }`). O que cada um significa no jogo (área, level/nó de progressão, saída, item, boss) é declarado no `schema.md` do jogo; **nunca** existe tópico prefixado por jogo.
- **`GameDefinition` + `ProfileConfig`**: cada jogo fornece ao motor o índice, os thresholds/sinais de perfil, a configuração de progressão (área inicial, áreas ignoradas, contexto de `recommended-for`, handlers de gating) e a estratégia de evidência. O pipeline determinístico é único (gating > preparo > próximo objetivo, dedupe, no máximo 1 por gatilho) e não contém `if (game === ...)`; os hardcodes de SMW saíram do motor para a definição de SMW, preservando o comportamento observável.
- **Wiki multi-jogo**: base única em `openwiki/<game-slug>/` (OKF v0.2), um jogo por pasta com `schema.md` e mapper para o índice canônico; `check:wiki` valida todos os jogos descobertos. O frontmatter de SMW no disco e seus caminhos de evidência (`power-ups/`, `castle`) permanecem inalterados; o HK usa `areas/`, `levels/`, `items/`, `bosses/` e `area.prerequisites` para gates.
- **Recorte inicial do Hollow Knight**: 5 áreas (`forgotten-crossroads`, `greenpath`, `fungal-wastes`, `city-of-tears`, `crystal-peak`), 7 levels (5 arenas e 2 laterais opcionais), 5 bosses (False Knight, Hornet, Mantis Lords, Soul Master, Crystal Guardian) e 5 itens (Mothwing Cloak, Mantis Claw, Lumafly Lantern, Desolate Dive, City Crest), com fontes e provenance; gate da demo: entrar em `crystal-peak` sem `lumafly-lantern` → recomendação do item. A wiki do HK é um recorte curado, não o jogo inteiro.
- **Fitas e demo**: fitas em `src/game/fitas/<game-slug>/<perfil>.json` com `"game"` no topo; o runner injeta o `game` em todo evento publicado. `npm run demo -- jogo=<slug> fita=<perfil> speed=<n>` tem default `jogo=super-mario-world`; as fitas de SMW foram movidas sem alterar conteúdo e o HK tem as 3 fitas (`casual`, `completionist`, `speedrunner`). O console mostra o jogo no cabeçalho (§2.7).
- **`WorldAdvisor`**: lê `game` do `profile_changed`, usa o escopo/prefixo `openwiki/<game>/`, rejeita `wikiPage` fora desse prefixo, inclui o jogo no prompt, deduplica por `(game, sessionId, perfil)` e publica a recomendação com o `game` do evento.

## 3. Estrutura de pastas (NestJS com camadas DDD)

```text
dio-spec-driven-development-hands-on/
├── package.json / tsconfig.json / vitest.config.ts / compose.yaml
├── AGENTS.md / CODING_STANDARDS.md / GLOSSARY.md / docs/adr/ / docs/agents/
├── docs/openwiki-setup.md           # guia de setup da base de conhecimento
├── knowledge/sources/               # digests das fontes (detonado, SM Wiki)
├── openwiki/                        # base de conhecimento dos jogos (OKF v0.2)
│   ├── INSTRUCTIONS.md              # brief: apenas conhecimento de jogo, multi-jogo
│   ├── quickstart.md                # índice dos jogos + retrieval
│   ├── super-mario-world/           # jogo 1 (slug do título)
│   │   ├── schema.md                # tipos de página e campos do jogo
│   │   ├── world-map.md             # esqueleto curado + gating
│   │   ├── areas/ · levels/ · power-ups/ · bosses/ · switch-palaces/
│   │   └── index.md
│   └── hollow-knight/               # jogo 2 — recorte curado
│       ├── schema.md · world-map.md · index.md
│       └── areas/ · levels/ · items/ · bosses/
├── .github/workflows/ci.yml         # CI: typecheck + test + check:wiki
└── src/
    ├── domain/                      # PURO, sem Nest — entidades e regras
    │   ├── events/                  # tópicos canônicos + envelope com game
    │   ├── profiler/                # regras de inferência (ProfileConfig)
    │   ├── knowledge/               # KnowledgeIndex canônico + GameRegistry/GameDefinition
    │   └── progression/             # regras de progressão (sobre a GameDefinition)
    ├── application/                 # Nest services (orquestração)
    │   ├── event-bus/               # contrato abstrato + MqttEventBus + ponte @EventPattern
    │   ├── profiler/                # PlayerProfiler service
    │   └── advisor/                 # ProgressionAdvisor service
    ├── infrastructure/              # adapters
    │   ├── knowledge/               # loader OKF multi-jogo + mapper por jogo
    │   └── mqtt/                    # config do microserviço + lifecycle do broker/MQTTX
    ├── game/                        # playthrough-runner + fitas/<game-slug>/*.json
    │   └── fitas/super-mario-world/ · fitas/hollow-knight/
    └── presentation/                # console-ui
├── scripts/check-wiki.ts           # validador do schema da wiki por jogo (CI)
└── tests/                           # suíte (vitest) + helpers/ (double do EventBus)
```

## 4. Contratos

### 4.1 Eventos de telemetria (publicados em `game/telemetry/<tipo>`)

| Tipo | Payload (`data`) | Notas |
|---|---|---|
| `area_entered` | `{ area: AreaId }` | areas: `yoshis-island`, `donut-plains`, `forest-of-illusion`, `chocolate-island`, `valley-of-bowser`, `star-road`, `special-zone` |
| `level_started` | `{ level: LevelId }` | |
| `level_completed` | `{ level: LevelId, exit: "normal" \| "secret" \| "keyhole", durationMs: number }` | `durationMs` alimenta o sinal de speedrunner |
| `inventory_opened` | `{ reason: "check" \| "collect" }` | sinal de perfil |
| `boss_engaged` | `{ boss: BossId, level: LevelId }` | castelos/arenas de boss |
| `item_acquired` | `{ item: ItemId }` | aquisição permanente (habilidade, chave ou item); sinal de perfil e de gating do HK |

Envelope comum de todo evento: `{ type, game, sessionId, ts, data }` — `game` ausente equivale a `super-mario-world` e é propagado nos eventos derivados. No fio MQTT, `@nestjs/microservices` o transporta como `{ pattern: event.type, data: event }` (`ClientProxy.emit`); o adaptador Python do `WorldAdvisor` desembrulha esse envelope ao receber e o reconstrói ao publicar (preservando `game`) — é o que faz a ponte `@EventPattern("game/#")` entregar a recomendação ao console.

O índice canônico carregado pelo loader tem `areas` (com `prerequisites`), `levels` (nós de progressão, `kind: main | side`, `boss`), `items` (`KnowledgeItem`: `id`, `name`, `effect`, `unlocks`, `recommendedFor`) e `bosses` (`KnowledgeBoss` com `level`, `defeatedUnlocks`); os mappers de cada jogo traduzem o frontmatter para essas formas.

### 4.2 Eventos derivados

| Tópico | Publicado por | Payload |
|---|---|---|
| `game/profile_changed` | PlayerProfiler | `{ profile: "casual" \| "completionist" \| "speedrunner", confidence: number, signals: string[] }` (envelope com `game`) |
| `game/recommendations` | ProgressionAdvisor | `{ source: "progression-advisor", profile, message: string, evidence: { wikiPage: string, events?: string[] } }` (envelope com `game`) |
| `game/recommendations` | WorldAdvisor | `{ source: "world-advisor", profile, message: string (pt-BR), evidence: { wikiPage: string, events?: string[] } }` — `wikiPage` é a página lida via MCP, dentro de `openwiki/<game>/` (envelope com `game`) |

### 4.3 Glossário (semilla para o `GLOSSARY.md` das skills)

- **Jogo (`game`)**: slug do título no envelope, na wiki e nas fitas; ausente = `super-mario-world`; desconhecido = descartado com log.
- **Fita de playthrough**: sequência de eventos que simula uma sessão de jogo, em `src/game/fitas/<game-slug>/<perfil>.json`.
- **Telemetria de gameplay**: os eventos publicados pelo jogo no broker, com `game`.
- **Gating**: pré-requisito que bloqueia acesso (Switch Palace/keyhole no SMW; `area.prerequisites` no HK).
- **Item**: capacidade/chave/objeto permanente (`item_acquired`); power-up é o caso SMW.
- **GameDefinition/ProfileConfig**: definições por jogo injetadas no motor único (índice, perfis, regras, evidência).
- *Avoid*: "quest" e "batalha" (o domínio é `level`, `boss_engaged`, `item`/power-up), "grafo tipado" (a wiki é a única camada).

## 5. Mundo de Super Mario World (esqueleto curado)

> **Fontes**: detonado **PC do Paulo** (PT-BR, ingestão primária) + **Super Mario Wiki** (validação canônica do gating — página *Secret exit*). Escolha registrada no Ticket #2 da etapa 01.
>
> | Fonte | Uso | Link |
> |---|---|---|
> | PC do Paulo — Detonado Super Mario World (2024, PT-BR) | **Ingestão primária** (texto completo, secret exits e Star World) | <https://www.pcdopaulo.com/2024/09/detonado-super-nintendo-super-mario.html> |
> | Super Mario Wiki — *Secret exit* | **Validação canônica do gating** (as 24 saídas secretas) | <https://www.mariowiki.com/Secret_exit> |
> | Super Mario Wiki — *Super Mario World* | Validação por nível/área | <https://www.mariowiki.com/Super_Mario_World> |
> | YouTube — Todas as Saídas Secretas | Referência visual das rotas | <https://www.youtube.com/watch?v=KjhSUdv5Lwo> |

Estrutura real simplificada para a demo (~5 áreas principais + camada secreta). As evidências exatas de cada página vêm do detonado na autoria da wiki.

| Área | Conteúdo | Papel no gating |
|---|---|---|
| **Yoshi's Island** (hub) | Fases 1–4, Yoshi's House, **Iggy's Castle** | Tutorial; boss libera Donut Plains |
| **Donut Plains** | Fases 1–4, **Green Switch Palace**, Donut Secret 1 (keyhole → **Star Road**), **Ludwig's Castle** | Switch Palace desbloqueia blocos "!" nos mundos seguintes; boss libera Forest of Illusion |
| **Forest of Illusion** | Fases com **múltiplas saídas** (labirinto: sem a saída secreta certa, repete-se a área), **Blue Switch Palace**, **Roy's Castle** | O **momento da demo**: casual entra em loop na floresta |
| **Chocolate Island** | Fases, Chocolate Secret, **Wendy's Castle** | Boss libera o acesso ao Valley of Bowser |
| **Valley of Bowser** | Fases 1–4, **Larry's Castle** (final) | Fim do caminho principal |
| **Star Road → Special Zone** | Acesso só por **secret exits/keyholes**; 8 níveis especiais | Conteúdo do completionist; expansão do conhecimento |

Power-ups como "equipamento": **Cape Feather** (voo — ideal para castelos), **Fire Flower**, **Yoshi** — o ProgressionAdvisor sugere qual levar ao `boss_engaged`.

### 5.1 Hollow Knight (recorte curado inicial)

O segundo jogo é **Hollow Knight**, na mesma interface e no mesmo motor determinístico. A wiki em `openwiki/hollow-knight/` é um **recorte curado** (não o jogo inteiro), com `schema.md`, `world-map.md` e páginas com `sources`:

- **Áreas**: `forgotten-crossroads`, `greenpath`, `fungal-wastes`, `city-of-tears`, `crystal-peak` (`area.prerequisites` para gates; `crystal-peak` exige `lumafly-lantern`).
- **Níveis**: 7 níveis — 5 arenas principais (`false-knight-arena`, `hornet-arena`, `mantis-lords-arena`, `soul-master-arena`, `crystal-guardian-arena`) e 2 laterais opcionais (`ancestral-mound`, `lake-of-unn`).
- **Bosses**: `false-knight`, `hornet`, `mantis-lords`, `soul-master`, `crystal-guardian` (associados a levels `main`).
- **Itens**: `mothwing-cloak`, `mantis-claw`, `lumafly-lantern`, `desolate-dive`, `city-crest` (habilidades, chaves e itens de gate, com `effect`, `unlocks` e `recommended-for` opcional).
- **Gate da demo**: entrar em `crystal-peak` sem `lumafly-lantern` adquirido → recomendação de gating apontando o item e sua página.
- **Fontes**: registradas em `knowledge/sources/` e citadas nas páginas; prosa em pt-BR e ids em inglês kebab-case.

## 6. Sequências de demo (fitas por jogo)

| Fita | Roteiro de eventos | Saída esperada no console |
|---|---|---|
| **super-mario-world/casual.json** | Caminho principal, sem segredos, inventário consultado com frequência, pausas longas | Perfil `casual`; ao entrar na Forest of Illusion, **loop**: ProgressionAdvisor detecta o gating e aponta a saída secreta; a leitura rica da wiki complementa (keyhole + power-up) |
| **super-mario-world/completionist.json** | Secret exits, Switch Palaces, Dragon Coins, inventário constante, revisita áreas | Perfil `completionist`; dicas do que falta coletar por área; caminho para a Star Road |
| **super-mario-world/speedrunner.json** | Deltas curtos, direto aos castelos (Iggy → Ludwig → Roy → Wendy → Larry), zero desvios | Perfil `speedrunner`; ProgressionAdvisor dá o próximo objetivo; a leitura rica da wiki complementa a rota |
| **hollow-knight/casual.json** | Áreas (`forgotten-crossroads`, `greenpath`, `fungal-wastes`, `city-of-tears`, `crystal-peak`), arenas de boss e itens de acesso (`city-crest`, `mothwing-cloak`); termina em `crystal-peak` sem `lumafly-lantern` | Perfil `casual`; próximo objetivo, preparo para boss e, no gate, recomendação de `lumafly-lantern` com evidência `openwiki/hollow-knight/items/lumafly-lantern.md` |
| **hollow-knight/completionist.json** | Adiciona os laterais `ancestral-mound` e `lake-of-unn` e os opcionais `mantis-claw` e `desolate-dive`; três `inventory_opened` com `reason: collect` | Perfil `completionist`; conteúdo opcional e recomendações de completude com evidência nas páginas dos itens/laterais |
| **hollow-knight/speedrunner.json** | Mesmas áreas/arenas/itens, mas com deltas curtos e zero opcionais | Perfil `speedrunner`; rota acelerada com próximo objetivo |

`npm run demo -- fita=casual` (default `jogo=super-mario-world`) sobe o EMQX, espera o MQTTX confirmar a subscrição, publica a fita no broker e imprime as recomendações no console enquanto os eventos aparecem no MQTTX. Para o Hollow Knight: `npm run demo -- jogo=hollow-knight fita=casual speed=0.1` (ou `speed=2`). A fita padrão é `casual`; `speed=<n>` acelera os delays. Para ver as origens do advisor e do WorldAdvisor na mesma demo, inicie o `world-advisor` antes da demo (instruções em [`agents/world-advisor/README.md`](./agents/world-advisor/README.md)): o observador `mqttx sub -t 'game/#'` mostra `progression-advisor` e `world-advisor` publicando em `game/recommendations`.

## 7. Testes

- **Unitários por componente** com o double síncrono do contrato (`tests/helpers/event-bus-double.ts`) e fitas mínimas: profiler (sinais → perfil; SMW preservado e `ProfileConfig` do HK), progression (gating/`area.prerequisites`, preparo por `recommended-for`, próximo objetivo, `item_acquired`, prioridades e dedupe), loader/check-wiki (frontmatter → índice; campo faltante = erro de schema; descoberta multi-jogo e falha rápida), fitas (por jogo, `game` injetado, CLI `jogo=`), console (formatação com jogo/origem/evidência).
- **`MqttEventBus`**: ClientProxy falso verifica tópico, envelope, QoS 1, entrega local isolada e drenagem com ack.
- **Contrato de eventos**: schema/tipo compartilhado — quebrar o payload quebra o build. A CI roda sem broker (`npm test` + `npm run typecheck` + `npm run check:wiki`, validando todos os jogos descobertos).
- **`world-advisor`**: suíte Python (`uv run pytest`) com fakes de MCP, LLM e barramento — sem broker, chave de API ou servidor MCP; cobre escopo/prefixo por jogo, rejeição de página fora do prefixo, prompt com jogo, dedupe `(game, sessionId, perfil)` e `game` na recomendação; job separado na CI.
