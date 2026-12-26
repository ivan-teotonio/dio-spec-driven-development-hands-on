# SCOPE · Game Copilot

> Documento de escopo do projeto. Decisões registradas em sessão de planejamento (nov/2026).
> Detalhes de arquitetura em [ARCHITECTURE.md](./ARCHITECTURE.md).

## 1. Contexto e tese

O projeto segue **Spec-Driven Development** com as Skills do Matt Pocock: o mesmo ciclo (`@grill-with-docs` → `@to-spec` → `@to-tickets` → `@implement`/`@tdd`/`@code-review` → `@retro`) aplicado a um sistema real, com arquitetura, eventos e evolução de infraestrutura.

**Tese**: features em sistema existente são onde o SDD brilha de verdade — e o operador responde com decisões de negócio próprias; o método transforma cada resposta em requisito testável.

## 2. Gancho de mercado

- **Grand Theft Auto VI** lançado em **19/11/2026** (PlayStation 5 / Xbox Series X|S) — o vídeo é gravado antes do release e publicado depois. Lançamento com audiência massiva: o jogador busca estratégia sem sair do jogo.
- Tendência associada: **sistemas operacionais para TV** que removem ads e telemetria e melhoram performance (ex.: [cleanyour.tv](https://cleanyour.tv/)) — a TV como plataforma computacional aberta.
- **Problem statement** (do briefing):

> **Oportunidade**: lançamentos de jogos com audiência massiva.
> **Problema**: jogadores enfrentam sobrecarga de informações ao buscar estratégias sem tempo real para jogos complexos, necessitando de pausas constantes.
> **Impacto**: interrupção da imersão e redução do engajamento.
> **Solução**: análise de contexto de gameplay em tempo real, entregando dicas e estratégias personalizadas ao jogador.

## 3. O sistema: Game Copilot

Um assistente de jogador que consome a **telemetria de gameplay** (eventos publicados num broker), infere o **perfil do jogador**, cruza com uma **base de conhecimento do mundo do jogo** (wiki) e publica **recomendações human-readable** — por um motor de regras determinístico.

O sistema é **multi-jogo com um único motor determinístico**. O primeiro jogo é **Super Mario World** (reconhecimento imediato da plateia, pré-requisitos reais e legíveis); o segundo é **Hollow Knight**, sobre o mesmo contrato de eventos, o mesmo motor de regras e a mesma interface — sem duplicar regras por jogo. A captura/análise de screenshot fica fora do escopo: o sistema **começa nos eventos**, que são mockados por "playthroughs" (fitas de eventos que simulam sessões reais de jogo). A mensagem explícita do projeto: *"amanhã você pluga o jogo que quiser na mesma interface"*.

## 4. Decisões registradas

| # | Decisão | Escolha | Motivo |
|---|---|---|---|
| 1 | Tese | O contrato primeiro, as decisões com o dono | A spec orienta a implementação |
| 2 | Divisão offline vs. evolução | Core pronto offline; a evolução = features via ciclo SDD completo | A evolução ensina o ciclo, não a digitação |
| 3 | Jogo da base de conhecimento | Super Mario World (primeiro jogo; Hollow Knight como segundo — #18) | Plateia conhece; gating por Switch Palaces/saídas secretas é didático; Sonic tem pré-requisito fraco |
| 4 | Camada de conhecimento | **Uma só**: wiki em formato OKF v0.2 (langchain-ai/openwiki), commitada no repo | Sem `graph.ts` paralelo: frontmatter = dado estruturado do motor; prosa = leitura rica; sem drift entre camadas |
| 5 | Autoria da wiki | OpenWiki + OpenCode (integração nativa) a partir de um detonado | Mesmo agente do curso; OKF portável; visualizador de grafo para slide |
| 7 | Perfis de jogador | `completionist`, `speedrunner`, `casual` | Vocabulário Mario; inferíveis a partir dos eventos (com timestamps) |
| 9 | Vocabulário | Eventos e componentes no domínio Mario (`level_started`, `boss_engaged`, power-ups) | Glossário registra; Avoid: "quest", "batalha" |
| 10 | Postura do operador | Responder com decisões próprias | O método transforma cada resposta em requisito testável |
| 11 | Terminal nas demos | Execução real, acelerada na edição quando necessário | A execução fica dinâmica; a entrevista é o conteúdo |
| 12 | Branches | Removidas após o merge; os PRs merged preservam o histórico; `main` sempre final | GitHub navegável; os PRs contam a evolução |
| 13 | Transporte de eventos | **MQTT real (EMQX 5)** via `@nestjs/microservices`; `EventBusService` abstrato, `MqttEventBus` única implementação de runtime; sem in-memory | A tese começa num broker; a seam é exercitada na gravação; ver [ADR-0001](./docs/adr/0001-mqtt-emqx.md) |
| 14 | Consumidor inteligente | Agente Python separado em `agents/world-advisor/` (uv), LangChain + OpenRouter, modelo default `google/gemma-4-31b-it` (pago), dica em pt-BR | LLM fora do caminho determinístico; não existe Gemini gratuito no OpenRouter em 29/11/2026; a variante `:free` deu 429 no pool upstream e os modelos free testados não honraram o structured output; ver [ADR-0002](./docs/adr/0002-world-advisor-python-mcp.md) |
| 15 | Gatilho do agente | Assina **somente** `game/profile_changed`; dedupe em memória por `(sessionId, profile)` (multi-jogo: `(game, sessionId, perfil)` — #24) | Non-goal: reagir a telemetria/cada evento; uma dica por perfil distinto por sessão |
| 16 | Evidência do agente | `openwiki_search`/`openwiki_read` via MCP stdio no escopo `super-mario-world` (multi-jogo: escopo/prefixo `openwiki/<game>/` — #24) (até `WORLD_ADVISOR_MAX_PAGES` páginas); `wikiPage` deve ser página lida, senão descarta; falha fechada com no máximo um retry | Nunca inventar segredo; sem publicação sem evidência real |
| 17 | Contrato de recomendação | `game/recommendations` aceita `source: "progression-advisor"` e `"world-advisor"`; `evidence.wikiPage` obrigatório e `events: string[]` opcional | Uma saída só para as duas origens, contrastáveis na mesma fita |
| 18 | Segundo jogo | **Hollow Knight** entra na mesma interface com recorte curado da wiki (5 áreas, 7 levels, 5 bosses e 5 itens), sem caminho paralelo de regras | Prova a tese "pluga o jogo que quiser"; um motor só, dirigido por definições por jogo |
| 19 | Identidade do jogo no contrato | Envelope aditivo `{ type, game, sessionId, ts, data }`; `game` ausente = `super-mario-world`; eventos derivados propagam `game`; estado de sessão indexado por `(game, sessionId)`; slug desconhecido é ignorado com log (falha fechada) | Multi-jogo sem quebrar fitas/gravações SMW; sessões homônimas de jogos diferentes não se misturam |
| 20 | Eventos canônicos compartilhados | Os 5 tópicos atuais + `game/telemetry/item_acquired` (`{ item }`); o mapeamento conceitual de cada jogo é declarado no `schema.md` dele; nunca tópico prefixado por jogo | Um contrato único de telemetria para todos os jogos |
| 21 | Perfis e `GameDefinition` | Perfis globais (`casual`, `completionist`, `speedrunner`) com `ProfileConfig` (sinais/thresholds) por jogo; regras de progressão parametrizadas por `GameDefinition` (índice, regras, evidência) sem `if (game === ...)`; HK: bootstrap 5, `speedrunner` mediana < 180 s e zero itens/laterais, `completionist` ≥ 2 opcionais ou ≥ 4 coletas | Extensibilidade por configuração e motor determinístico único |
| 22 | Wiki multi-jogo e índice canônico | Boot descobre `openwiki/*/` com `schema.md` e monta `GameRegistry` (`slug → KnowledgeIndex`), fail fast; `check:wiki` valida cada jogo pelo seu schema; índice canônico com `KnowledgeItem`/`items`, `KnowledgeArea.prerequisites` e `KnowledgeBoss.level`; SMW mantém frontmatter (`power-up`, `castle`, `power-ups/`) e caminhos de evidência via mapper | Uma camada de conhecimento por jogo, sem alterar a wiki de SMW |
| 23 | Regras determinísticas do HK | Gating por `area.prerequisites` sem item adquirido → página do item; preparo em `boss_engaged` via `recommended-for`; próximo objetivo = primeira área por `order` com boss não derrotado; prioridade gating > preparo > objetivo, dedupe e evidência por jogo | Mesmo pipeline genérico; gate da demo: `crystal-peak` sem `lumafly-lantern` |
| 24 | `WorldAdvisor` por jogo | Lê `game` de `profile_changed`; retrieval no escopo/prefixo `openwiki/<game>/`; rejeita `wikiPage` fora do prefixo; prompt menciona o jogo; dedupe `(game, sessionId, perfil)`; recomendação publicada carrega `game` | Dica sempre do jogo certo, com evidência real; falha fechada preservada |
| 25 | Fitas, demo e console multi-jogo | Fitas em `src/game/fitas/<game-slug>/<perfil>.json` com `"game"` no topo; runner injeta `game` em todo evento; fitas SMW movidas sem alterar conteúdo; 3 fitas de demo do HK (casual, completionist, speedrunner); `npm run demo -- jogo=<slug> fita=<perfil> speed=<n>` com default `super-mario-world`; console exibe o jogo no cabeçalho | Demo multi-jogo sem quebrar os comandos de SMW |
| 26 | Recorte inicial do Hollow Knight | Wiki curada com áreas `forgotten-crossroads`, `greenpath`, `fungal-wastes`, `city-of-tears`, `crystal-peak`; 7 levels (5 arenas e 2 laterais opcionais); bosses False Knight, Hornet, Mantis Lords, Soul Master e Crystal Guardian; itens Mothwing Cloak, Mantis Claw, Lumafly Lantern, Desolate Dive e City Crest; prosa pt-BR, ids kebab-case, `sources` obrigatórias | Curadoria mínima verificável contra fontes; o jogo inteiro fica para expansão futura |

## 5. Non-goals (explícitos nas specs)

- ❌ Captura e análise de screenshot real (OCR/vision) — o sistema começa nos eventos mockados.
- ❌ LLM no caminho determinístico — `PlayerProfiler` e `ProgressionAdvisor` são regras puras; LLM apenas no `WorldAdvisor`.
- ❌ UI/overlay — o sistema termina nas recomendações textuais no console.
- ❌ Kafka/RabbitMQ, persistência/replay de mensagens, TLS/autenticação MQTT e dashboard do EMQX.
- ❌ Agente reagindo a cada evento e tracing ponta a ponta.
- ❌ Cobrir o jogo **Hollow Knight inteiro** na wiki (todas as áreas, bosses, charms, DLC, finais) — apenas o recorte curado inicial.
- ❌ Duplicar o motor de regras/perfis por jogo, criar eventos prefixados por jogo ou dar ao agente mecânicas além de `item_acquired` e das três regras determinísticas do HK.
- ❌ Novo enum de perfis por jogo ou inferência de perfil por LLM; os perfis continuam globais.

## 6. Estágios, tickets e PRs

O desenvolvimento acontece em **estágios** (que organizam as issues) e em **tickets** (a unidade de trabalho). O projeto é **NestJS** com camadas **DDD** (`domain/` puro sem Nest · `application/` serviços · `infrastructure/` adapters · `presentation/` console). Cada **ticket** tem uma branch própria (`ticket/<issue>-<slug>`) e um **PR próprio** para a `main`, com `Closes #N` no corpo — o merge fecha o sub-issue correspondente. O merge acontece no fechamento do ticket (TDD/review verdes); a branch é **removida após o merge** (o PR merged preserva o histórico); a `main` recebe a evolução ticket a ticket — sempre verde.

| # | Estágio (issue-pai) | Entregável | Quando | Tag |
|---|---|---|---|---|
| 01 | #1 `knowledge-base` | Wiki OpenWiki do SMW (OKF): schema + mundo + entidades | Offline, com apoio do agente | `v0.1` ✅ |
| 02 | issue do estágio | **Bootstrap NestJS + DDD**: tipos de evento + EventBus (`@nestjs/event-emitter`, in-memory síncrono) | Offline | `v0.2` ✅ |
| 03 | issue do estágio | `knowledge-loader`: OKF → `KnowledgeIndex` (fail fast) + fixtures | Offline | `v0.3` ✅ |
| 04 | issue do estágio | `PlayerProfiler` (3 perfis) + `ProgressionAdvisor` (services `@OnEvent`) | Offline | `v0.4` ✅ |
| 05 | issue do estágio | 3 fitas (JSON) + runner com `--speed` + console + `npm run demo` — **barramento in-memory** (sem broker, sem docker) | Offline | `v0.5` ✅ |
| 06 | issue do estágio | **Upgrade NestJS 11 → 12**: os `@nestjs/*` na v12 (ESM-only — nosso `type: module` ✓), o migration guide revisado (hook ordering, lifecycle), a suíte verde; a **observabilidade nativa** (`@nestjs/observe`) fica disponível para quando o projeto precisar | Offline | `v0.6` ✅ |
| 07 | #35 (ticket #36) | **Migração MQTT**: EMQX 5 via podman compose, `MqttEventBus` sobre `@nestjs/microservices`, QoS 1 + drenagem, `npm run demo` com observador MQTTX; in-memory removido | Gravado ao vivo | `v0.7` ✅ |
| 08 | #38 (tickets #39/#40) | **WorldAdvisor**: agente Python separado (MQTT + MCP + OpenRouter), dica em pt-BR com `evidence.wikiPage` real, fakes na suíte, docs/ADR 0002 | Gravado ao vivo | `v0.8` ✅ |
| 09 | #1 (spec multi-jogo no fork) | **Multi-jogo com Hollow Knight**: envelope `game`, `item_acquired`, `GameRegistry`/`GameDefinition`/`ProfileConfig`, wiki `openwiki/hollow-knight/` (recorte curado), regras HK, fitas por jogo + `jogo=` no demo, 3 fitas de demo do HK (casual, completionist, speedrunner), `WorldAdvisor` por jogo, docs/glossário multi-jogo | Offline (wiki curada com apoio do agente) | `v0.9` ✅ |
- O projeto é este repositório; **cada ticket = branch + PR** com `Closes #N`; o merge acontece no fechamento do ticket e a branch é removida — os PRs merged, em ordem, são a evolução do curso.
- O estágio 07 substitui o barramento in-memory das etapas 02–05 por MQTT real; o estágio 08 acrescenta o agente Python como processo separado, sem tocar nas regras determinísticas; o estágio 09 introduz o multi-jogo (Hollow Knight) na mesma interface, sem duplicar o motor de regras.
- `@setup-matt-pocock-skills` na raiz ✅ (tracker **GitHub Issues**, labels de triagem, single-context).

## 7. Checklist de execução

O checklist vivo (o que está feito, o que falta) mora em **uma fonte só**: [`AGENTS.md`](./AGENTS.md) §Estado atual — consulte lá. Esta seção guardava a cópia e foi podada para não duplicar.

## 8. Referências

- **Fontes do jogo (etapa 01)**: [Detonado PC do Paulo](https://www.pcdopaulo.com/2024/09/detonado-super-nintendo-super-mario.html) · [Super Mario Wiki — Secret exit](https://www.mariowiki.com/Secret_exit) · [SM Wiki — Super Mario World](https://www.mariowiki.com/Super_Mario_World) · [YouTube — Saídas Secretas](https://www.youtube.com/watch?v=KjhSUdv5Lwo)
- **Fontes do Hollow Knight (etapa 09)**: registradas em `knowledge/sources/` e citadas nas páginas de `openwiki/hollow-knight/` (provenance obrigatória por página).

- [Matt Pocock Skills](https://github.com/mattpocock/skills) · [OpenCode](https://opencode.ai/docs)
- [langchain-ai/openwiki](https://github.com/langchain-ai/openwiki) · [Open Knowledge Format (OKF) v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md)
- [cleanyour.tv](https://cleanyour.tv/) · [Rockstar — GTA VI 19/11/2026](https://www.rockstargames.com/newswire/article/ak3ak31a49a221/grand-theft-auto-vi-is-now-set-to-launch-november-19-2026)
- Curso DIO: [README](https://github.com/thpoiani/dio-spec-driven-development) · [slides](https://github.com/thpoiani/dio-spec-driven-development/tree/main/slides)
