import { beforeEach, describe, expect, it } from "vitest";
import {
  GAME_TOPIC,
  type GameEvent,
} from "../src/domain/events/game-events.js";
import { EventBusService } from "../src/application/event-bus/event-bus.service.js";
import {
  attachConsole,
  formatRecommendation,
} from "../src/presentation/console/console-ui.js";
import { EventBusDouble } from "./helpers/event-bus-double.js";

function recommendationEvent(
  ts: number,
  message: string,
  profile: string,
  source: string,
  wikiPage: string,
  game?: string,
): GameEvent<"game/recommendations"> {
  return {
    type: "game/recommendations",
    game,
    sessionId: "s1",
    ts,
    data: { source, profile, message, evidence: { wikiPage } },
  } as GameEvent<"game/recommendations">;
}

describe("formatRecommendation", () => {
  it("formata com a origem, o perfil, a mensagem e a evidência", () => {
    const line = formatRecommendation(
      recommendationEvent(
        250,
        "A saída normal de forest-of-illusion-4 não progride — o caminho é a saída secreta.",
        "casual",
        "progression-advisor",
        "openwiki/super-mario-world/levels/forest-of-illusion-4.md",
      ),
    );

    expect(line).toContain("[250ms]");
    expect(line).toContain("[progression-advisor]");
    expect(line).toContain("(perfil: casual)");
    expect(line).toContain("não progride");
    expect(line).toContain("evidência: openwiki/super-mario-world/levels/forest-of-illusion-4.md");
    expect(line).toContain("super-mario-world");
  });

  it("exibe o jogo da sessão no cabeçalho", () => {
    const line = formatRecommendation(
      recommendationEvent(
        10,
        "Leve a Lumafly Lantern.",
        "casual",
        "progression-advisor",
        "openwiki/hollow-knight/items/lumafly-lantern.md",
        "hollow-knight",
      ),
    );

    expect(line).toContain("hollow-knight");
    expect(line).toContain("(perfil: casual)");
    expect(line).toContain("openwiki/hollow-knight/items/lumafly-lantern.md");
  });
});

describe("attachConsole", () => {
  it("imprime cada recomendação via o out injetado", () => {
    const saidas: string[] = [];
    const bus = new EventBusDouble();
    attachConsole(bus, (line) => saidas.push(line));

    bus.publish(
      recommendationEvent(
        1,
        "Leve a Cape Feather para o castelo — voo planado nos obstáculos altos.",
        "casual",
        "world-advisor",
        "openwiki/super-mario-world/power-ups/cape-feather.md",
      ),
    );

    expect(saidas).toHaveLength(1);
    expect(saidas[0]).toContain("Cape Feather");
    expect(saidas[0]).toContain("world-advisor");
  });
});
