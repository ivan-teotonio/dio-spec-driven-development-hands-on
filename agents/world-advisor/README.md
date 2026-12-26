# WorldAdvisor

Consumidor inteligente multi-jogo do Game Copilot: processo Python separado que assina `game/profile_changed`, lê o `game` do evento (ausente = `super-mario-world`), consulta a prosa da wiki no escopo/prefixo `openwiki/<game>/` via MCP e publica uma dica em pt-BR em `game/recommendations` com `source: "world-advisor"`, o `game` da sessão e `evidence.wikiPage` apontando para uma página efetivamente lida e dentro do prefixo do jogo. Página fora do prefixo, inventada, jogo desconhecido/sem páginas ou falha de MCP/LLM → não publica. As regras determinísticas (`PlayerProfiler`, `ProgressionAdvisor`) não mudam, não conhecem LLM e também são multi-jogo via `GameDefinition`.

## Estrutura

- `src/world_advisor/`: modelos do contrato `game/#` (com `game` no envelope), portas (`WikiRetriever`, `AdviceModel`, `EventBus`), regra `WorldAdvisor.advise` e adapters (MCP stdio com prefixo por jogo, LangChain/OpenRouter com prompt do jogo, MQTT/paho).
- `tests/`: doubles de MCP, LLM e barramento — nenhuma chamada de rede na suíte.
- `__main__.py`: entrypoint `uv run --project agents/world-advisor agents/world-advisor`.

## Testes

```bash
cd agents/world-advisor
uv run pytest -q
```

Sem broker, servidor MCP, chave de API ou `.env`.

## Configuração

Na raiz do repositório:

```bash
cp agents/world-advisor/.env.example agents/world-advisor/.env
# preencher OPENROUTER_API_KEY no .env (nunca commitar)
```

| Variável | Default | Uso |
|---|---|---|
| `OPENROUTER_API_KEY` | — | credencial do OpenRouter |
| `WORLD_ADVISOR_MODEL` | `google/gemma-4-31b-it` | modelo via LangChain/`ChatOpenAI` (versão paga: a variante `:free` sofre 429 no pool upstream e os modelos free testados não honram o structured output) |
| `WORLD_ADVISOR_MAX_PAGES` | `3` | limite de páginas lidas por mudança de perfil |
| `MQTT_URL` | `mqtt://127.0.0.1:1883` | mesmo EMQX da demo |
| `WORLD_ADVISOR_ROOT` | descoberto por `openwiki/` | raiz do checkout para o MCP (`cwd`) |

## Demo: as duas origens na mesma fita

```bash
# terminal 1 — agente (inicie antes da fita)
uv run --project agents/world-advisor agents/world-advisor

# terminal 2 — observador opcional do barramento
./node_modules/.bin/mqttx sub -t 'game/#' -h 127.0.0.1 -p 1883

# terminal 3 — demo (o próprio Demo já abre um observador)
npm run demo -- fita=completionist

# ou com o segundo jogo: Hollow Knight
npm run demo -- jogo=hollow-knight fita=casual speed=0.1
```

O console e o observador mostram `game/recommendations` de `progression-advisor` e de `world-advisor`. O agente publica no máximo uma dica por `(game, sessionId, perfil)`; o retrieval usa o escopo/prefixo `openwiki/<game>/`, o prompt menciona o jogo e a recomendação publicada carrega o `game` do evento. Se o modelo citar página fora do prefixo/do retrieval, se o MCP/LLM falhar ou se a chave estiver ausente, nenhuma recomendação é publicada. O retry é único (falha fechada).

A fita dura ~1,85 s em `speed=1`, enquanto uma chamada ao modelo pode levar alguns segundos. Para ver a dica do agente no próprio console da demo, rode `npm run demo -- fita=completionist speed=0.1` (ou mantenha o observador `mqttx sub` aberto depois que a demo terminar).

## Contrato na hora da publicação

O payload segue o envelope do `@nestjs/microservices` usado pelo restante de `game/#`:

```json
{
  "pattern": "game/recommendations",
  "data": {
    "type": "game/recommendations",
    "game": "hollow-knight",
    "sessionId": "casual-demo",
    "ts": 500,
    "data": {
      "source": "world-advisor",
      "profile": "casual",
      "message": "dica em português do Brasil",
      "evidence": { "wikiPage": "openwiki/hollow-knight/items/lumafly-lantern.md", "events": ["game/profile_changed"] }
    }
  }
}
```

Ver [ADR-0002](../../docs/adr/0002-world-advisor-python-mcp.md) e a seção 2.5 de [`ARCHITECTURE.md`](../../ARCHITECTURE.md).
