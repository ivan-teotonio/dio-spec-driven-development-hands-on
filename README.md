# Game Copilot

Assistente de gameplay: **telemetria de gameplay → barramento de eventos → motor de regras determinístico → recomendações no console**. Suporta **Super Mario World** e **Hollow Knight** na mesma interface, com um único motor determinístico.

> Curso: [Spec-Driven Development (DIO)](https://github.com/thpoiani/dio-spec-driven-development) · Slides desta aula: [Spec-Driven Development: da spec ao produto](https://thpoiani.github.io/dio-spec-driven-development-hands-on/).

## Como executar

Requisitos: **Node 22+**, npm e **Podman com `podman compose`** (broker MQTT na porta 1883).

```bash
npm install
```

### Demo (o momento canônico)

O comando sobe o EMQX, espera o MQTTX CLI confirmar a subscrição em `game/#`, publica a fita no broker e imprime as recomendações no console enquanto os eventos aparecem no MQTTX — tudo sem comandos extras:

```bash
npm run demo
```

Uma fita específica, acelerada (o recomendado para ver o loop do casual na Forest of Illusion):

```bash
npm run demo -- fita=casual speed=2
```

Para rodar o Hollow Knight, selecione o jogo com `jogo=` (default `super-mario-world`):

```bash
npm run demo -- jogo=hollow-knight fita=casual speed=0.1
```

As fitas oficiais por jogo:

- `super-mario-world`: `casual.json`, `completionist.json`, `speedrunner.json`
- `hollow-knight`: `casual.json`, `completionist.json`, `speedrunner.json`

O broker também pode ser controlado à parte:

```bash
npm run broker:up     # podman compose up -d
npm run broker:down   # podman compose down
```

### App Nest

Microserviço MQTT puro (sem HTTP); exige broker já rodando:

```bash
npm run broker:up
npm start
```

A URL do broker é configurável por `MQTT_URL` (padrão: `mqtt://127.0.0.1:1883`). O broker é stock, sem usuário/senha — somente a porta 1883 é publicada. Ver [ADR-0001](./docs/adr/0001-mqtt-emqx.md).

### Qualidade

```bash
npm test             # suíte (vitest)
npm run test:watch   # suíte em watch
npm run typecheck    # tsc --noEmit
npm run check:wiki   # valida o schema da wiki OpenWiki
```

Para o agente Python (`WorldAdvisor`):

```bash
cd agents/world-advisor
uv run pytest -q
```

### Wiki visual (grafo do conhecimento)

A base de conhecimento (`openwiki/`) pode ser explorada como grafo interativo com leitor Markdown lado a lado:

```bash
npm install -g openwiki   # CLI (uma vez; Node 22.22+)
openwiki visualize        # abre o navegador (loopback, padrão porta 4321)
```

O grafo é construído dos links Markdown entre as páginas (`## Conexões` em cada conceito) e atualiza ao vivo conforme a wiki é editada. Opções úteis:

```bash
openwiki visualize --port 4400 --no-open    # porta específica, sem abrir o browser
openwiki visualize openwiki --export site/graph   # export estático (hospedável)
```

## O que roda hoje (`v0.9`)

| Componente | O que faz |
|---|---|
| **MqttEventBus** | contrato `EventBusService` sobre `@nestjs/microservices`: `ClientProxy.emit` com QoS 1, ponte `@EventPattern('game/#')`, `drain()` com ack antes de fechar |
| **EMQX + MQTTX CLI** | broker local sem credenciais (`compose.yaml`) e observador aberto automaticamente pela demo |
| **PlayerProfiler** | infere o perfil (`casual`, `completionist`, `speedrunner`) pela agregação dos eventos com timestamps; o `ProfileConfig` é por jogo |
| **ProgressionAdvisor** | regras determinísticas do motor único (gating > preparo para boss > próximo objetivo), com `source` e `evidence` da wiki |
| **knowledge-loader + GameRegistry** | wiki multi-jogo (OKF) em `openwiki/<game-slug>/`, schema por jogo, índice canônico, fail fast |
| **WorldAdvisor** | agente Python separado por jogo: assina `game/profile_changed`, lê o `game`, consulta a prosa no escopo/prefixo `openwiki/<game>/` e publica dica em pt-BR com `evidence.wikiPage` real — [como rodar](./agents/world-advisor/README.md) |
| **Console UI** | imprime perfis e recomendações com a origem, o jogo e a evidência |

O contrato de eventos (8 tópicos, payloads tipados) está em `src/domain/events/game-events.ts` e documentado no [ARCHITECTURE.md](./ARCHITECTURE.md).

## O jogo escolhido e as decisões

- **Jogo escolhido**: Hollow Knight (segundo jogo), junto ao Super Mario World (primeiro), na mesma interface e motor determinístico.
- **Decisões da spec**: envelope `game` (ausente = `super-mario-world`); motor único dirigido por `GameDefinition`/`ProfileConfig`; wiki única por jogo em `openwiki/<game-slug>/`; `item_acquired` canônico; `WorldAdvisor` por jogo com escopo/prefixo `openwiki/<game>/`.
- **O que ficou de fora**: captura/OCR de screenshot, LLM no caminho determinístico, UI, Kafka/RabbitMQ, persistência/replay, TLS/autenticação MQTT, agente reagindo a cada evento, cobrir Hollow Knight inteiro na wiki, duplicar regras/perfis por jogo, criar eventos prefixados por jogo.

## Como o motor separa o que é comum do que é de cada jogo

- O motor (`PlayerProfiler`/`ProgressionAdvisor`) é genérico: mesma pipeline (gating > preparo para boss > próximo objetivo), mesmos eventos canônicos e dedupe. Não há `if (game === ...)`.
- Cada jogo fornece `GameDefinition`/`ProfileConfig`: índice da wiki, thresholds/sinais de perfil, regras de progressão e estratégia de evidência específicas.

## Como rodar a demo do jogo novo

Comando:

```bash
npm run demo -- jogo=hollow-knight fita=casual speed=0.1
```

Exemplo de saída do console (recomendações do Hollow Knight):

```text
▶ Game Copilot — hollow-knight · fita "casual" (speed 0.1x)
[120ms] [progression-advisor] · hollow-knight (perfil: casual)
  Para entrar em Crystal Peak, você precisa de Lumafly Lantern — ilumina passagens escuras.
  evidência: openwiki/hollow-knight/items/lumafly-lantern.md
```

## Estrutura

```text
src/
├── domain/          # puro, sem Nest: tipos de evento, regras do profiler, KnowledgeIndex
├── application/     # serviços Nest: EventBus, profiler, advisor
├── infrastructure/  # adapters: knowledge-loader + mqtt (config e lifecycle do broker)
├── presentation/    # console-ui
└── game/            # fitas de playthrough (JSON), runner e demo
```

O transporte in-memory (`@nestjs/event-emitter`) foi removido; os testes usam um double síncrono do contrato em `tests/helpers/`.

## Documentação

| Documento | Conteúdo |
|---|---|
| [SCOPE.md](./SCOPE.md) | Escopo, decisões, non-goals, estágios |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Arquitetura, componentes, contratos (eventos, perfis), fitas de demo |
| [GLOSSARY.md](./GLOSSARY.md) | Vocabulário canônico e lista de *Avoid* (naming) |
| [ADR-0001](./docs/adr/0001-mqtt-emqx.md) | Decisão do transporte MQTT/EMQX |
| [ADR-0002](./docs/adr/0002-world-advisor-python-mcp.md) | Decisão do WorldAdvisor (agente Python + MCP + OpenRouter) |
| [slides/outline.md](./slides/outline.md) | Esqueleto da apresentação (skill dio-slides) |
| [AGENTS.md](./AGENTS.md) | Guia para sessões de agente: estado, fluxo, decisões vinculantes |

## Como acompanhar

- **Issues**: specs e tickets de cada estágio (issue-pai + sub-issues com dependências nativas) — labels `ready-for-agent` / `ready-for-human`.
- **Pull Requests**: um PR por ticket, merged em ordem — os PRs merged são a evolução do projeto (as branches são removidas após o merge).
- **Wiki**: `openwiki/` (OpenWiki, formato OKF) — a base de conhecimento dos jogos (Super Mario World e Hollow Knight).
