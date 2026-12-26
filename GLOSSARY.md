# GLOSSARY · Game Copilot

Vocabulário canônico do domínio: um **núcleo game-agnostic** compartilhado por todos os jogos e o **vocabulário específico** de cada jogo suportado. Os termos daqui ligam **identificadores em código**, nomes de eventos, páginas da wiki e documentação. A coluna *Avoid* é uma regra de naming: reviewers a aplicam também a nomes de variáveis, tipos e tópicos.

## Núcleo canônico (independente de jogo)

| Termo | Sentido | Uso em código | Avoid |
|---|---|---|---|
| **jogo (`game`)** | Slug do título no envelope de eventos, na wiki e nas fitas (ex.: `super-mario-world`, `hollow-knight`). Ausente = `super-mario-world`; slug desconhecido em runtime é ignorado com log (falha fechada) | `GameEvent.game`, `GameDefinition`, `GameRegistry`, `openwiki/<game-slug>/` | "gameId" numérico, "servidor por jogo" |
| **fita de playthrough** | Sequência de entradas com `delayMs` que simula uma sessão de jogo; declara o `game` no topo | `src/game/fitas/<game-slug>/<perfil>.json`, `parseFita`, `runPlaythrough` | "cenario", "script de teste" |
| **telemetria de gameplay** | Eventos publicados pelo jogo (ou pela fita) com `{ type, game, sessionId, ts, data }` | `GameEvent`, `game/telemetry/*` | "log", "clickstream" |
| **sessão** | Instância de uma partida de um jogo; estado indexado por `(game, sessionId)` | `sessionId` + `game` no envelope | "sessão global", "sala" |
| **tópico** | Nome do canal MQTT; igual a `event.type`; nunca prefixado por jogo | `GameTopic`, `GAME_TOPIC` | "canal", "rota", "tópico por jogo" |
| **barramento de eventos** | A seam `EventBusService` (`publish` / `subscribe` / `drain`), independente do transporte | `EventBusService`, `MqttEventBus` | "fila", "event emitter" |
| **broker MQTT** | EMQX 5 local, sem credenciais; transporte único do runtime | `compose.yaml`, `MQTT_URL`, `broker:up` | "mensageria enterprise", "Kafka", "RabbitMQ" |
| **drenagem** | Espera pelos acks de publicação e por um curto silêncio nas entregas antes de fechar | `EventBusService.drain()` | "flush manual", "sleep" |
| **perfil de jogador** | Inferência determinística a partir da telemetria: `casual`, `completionist`, `speedrunner`. Os três perfis são globais; os sinais e thresholds vêm do `ProfileConfig` de cada jogo | `PlayerProfile`, `PlayerProfilerService`, `ProfileConfig` | "persona", "segmento", "perfil por jogo" |
| **gating** | Pré-requisito que bloqueia o progresso (Switch Palace, saída secreta, keyhole, boss, item de área) | `progression-advisor`, frontmatter da wiki | "quest", "missão", "trava de progressão" |
| **item** | Capacidade, chave ou objeto permanente que altera o que o jogador pode acessar; adquirido via `item_acquired` | `game/telemetry/item_acquired` (`{ item }`), `KnowledgeItem`/`items` | "quest item", "inventário genérico" |
| **área** | Região do mundo do jogo, ordenada e com desbloqueios/pré-requisitos | `KnowledgeArea` (`id`, `name`, `order`, `unlocks`, `prerequisites`), `area_entered` | "quest", "mapa" |
| **level (nó de progressão)** | Fase, arena ou desafio que o jogador inicia/conclui; pode ser principal ou lateral | `KnowledgeLevel`, `level_started`, `level_completed` | "quest", "batalha", "nó genérico" |
| **boss** | Chefe associado a um level; derrotá-lo pode desbloquear uma área | `KnowledgeBoss` (`level`, `defeatedUnlocks`), `boss_engaged` | "batalha" |
| **índice canônico (`KnowledgeIndex`)** | Visão em memória do conhecimento de um jogo, normalizada pelo mapper do jogo a partir do frontmatter | `KnowledgeIndex`, `items`, `prerequisites`, `level` em `KnowledgeBoss` | "grafo tipado", "índice por jogo no motor" |
| **GameDefinition** | Definição injetada no motor com índice, `ProfileConfig`, regras de progressão e estratégia de evidência de um jogo; o motor não ramifica por slug | `GameDefinition`, `GameRegistry` | "if (game === ...)", "regra duplicada" |
| **recomendação (recommendation)** | Saída textual do sistema para o jogador: regra determinística ou dica do agente, sempre com `source` e `evidence` | `game/recommendations`, `RecommendationData`, `RecommendationDraft` | "dica solta", "sugestão" |
| **evidência** | Origem da recomendação: `wikiPage` obrigatório (página efetivamente lida e dentro de `openwiki/<game>/`) e `events` opcional | `evidence` no payload de `game/recommendations` | "citation", "debug info" |
| **WorldAdvisor** | Consumidor inteligente com LLM: assina só `game/profile_changed`, lê o `game`, faz retrieval no escopo/prefixo `openwiki/<game>/` via MCP e publica recomendação com evidência real — fora do caminho determinístico | `agents/world-advisor/`, `WorldAdvisor`, `game/recommendations` | "agente reativo por evento", "LLM nas regras" |
| **double** | Implementação síncrona do contrato usada só nos testes (não é transporte) | `tests/helpers/event-bus-double.ts` | "mock do broker", "fake MQTT" |

**Regras vinculantes do núcleo:**

- **Avoid "quest" e "batalha"** em todo o projeto — o domínio é `level`, `boss_engaged`, `item`/power-up.
- O **frontmatter da wiki é a única camada estruturada** de conhecimento — não existe `graph.ts` paralelo.
- `PlayerProfiler` e `ProgressionAdvisor` são regras puras e determinísticas; LLM apenas no `WorldAdvisor`.
- Os **eventos canônicos são compartilhados** por todos os jogos (os 5 de telemetria atuais + `item_acquired`); o mapeamento conceitual de cada jogo vive no `schema.md` dele — nunca há tópico prefixado por jogo.
- `evidence.wikiPage` só aponta para página efetivamente lida; no `WorldAdvisor`, página fora do prefixo `openwiki/<game>/` ou inventada descarta a recomendação.
- A wiki contém **apenas conhecimento de jogo**; arquitetura e decisões vivem nos docs do projeto.

## Vocabulário por jogo

### Super Mario World (`super-mario-world`)

| Termo | Sentido | Uso em código/wiki | Avoid |
|---|---|---|---|
| **power-up** | Item do Mario que altera a capacidade do jogador (Cape Feather, Fire Flower, Yoshi) | páginas `power-ups/` (tipo `power-up`), `KnowledgeItem`/`items` no índice canônico | "equipamento", "buff" |
| **saída secreta / keyhole** | Saída alternativa de uma fase; alimenta o perfil `completionist` e a Star Road | `exit: "secret" \| "keyhole"` | "hidden quest", "easter egg" |
| **Switch Palace** | Ativa blocos "!" que desbloqueiam caminhos no mundo | páginas `switch-palaces/` na wiki | "portal", "checkpoint" |
| **castelo** | Nível com boss de castelo/fortaleza (ex.: `iggys-castle`) | `KnowledgeBoss.level` (mapeado de `castle` no frontmatter SMW) | "dungeon", "batalha" |
| **contexto "castelos"** | Alvo de `recommended-for` de power-ups usados em castelos/fortalezas | `recommended-for`, `GameDefinition` de SMW | usar em outros jogos |

- O frontmatter de SMW no disco **não muda**: tipos `power-up`/`switch-palace`, campo `castle`, diretório `power-ups/` e caminhos de evidência `openwiki/super-mario-world/...` são preservados pelo mapper.

### Hollow Knight (`hollow-knight`)

| Termo | Sentido | Uso em código/wiki | Avoid |
|---|---|---|---|
| **área com pré-requisito** | Área cujo acesso exige item/habilidade; `prerequisites` lista ids de itens | `KnowledgeArea.prerequisites`, `areas/` | "quest", "porta mágica" |
| **item** | Habilidade, chave ou charm permanente (ex.: Mothwing Cloak, Lumafly Lantern, Mantis Claw) | `item_acquired` (`{ item }`), páginas `items/`, `KnowledgeItem` | "power-up do Mario", "equipamento" |
| **level (arena/desafio)** | Nó de progressão do HK, `kind: main` ou `side`, com `boss` booleano | `KnowledgeLevel`, `levels/` | "fase do Mario", "quest" |
| **boss** | Chefe do HK associado a um level (ex.: False Knight, Hornet, Mantis Lords) | `KnowledgeBoss.level`, `bosses/` | "batalha", "castelo" |
| **`recommended-for`** | Contexto (boss/level/área) em que um item é recomendado no preparo | `recommendedFor`, `GameDefinition` do HK | "melhor item genérico" |

- O `schema.md` do HK declara os tipos `area`, `level`, `item`, `boss` (sem `switch-palace` e sem página `gate` separada: gates moram em `area.prerequisites`).
- A wiki do HK é um **recorte curado** (5 áreas, 7 levels — 5 arenas e 2 laterais opcionais, 5 bosses, 5 itens) com prosa em pt-BR, ids em inglês kebab-case e `sources` obrigatórias; o gate da demo é `crystal-peak` sem `lumafly-lantern`.
