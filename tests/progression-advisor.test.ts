import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GAME_TOPIC,
  type GameEvent,
  type GameTopic,
  type PlayerProfile,
} from "../src/domain/events/game-events.js";
import {
  type KnowledgeIndex,
  type KnowledgeLevel,
} from "../src/domain/knowledge/knowledge-index.js";
import { GameRegistry } from "../src/domain/knowledge/game-registry.js";
import { EventBusService } from "../src/application/event-bus/event-bus.service.js";
import { ProgressionAdvisorService } from "../src/application/advisor/progression-advisor.service.js";
import { EventBusDouble } from "./helpers/event-bus-double.js";

interface RecommendationView {
  source: string;
  profile: string;
  message: string;
  evidence: { wikiPage: string };
  game?: string | undefined;
  sessionId: string;
}

function level(
  id: string,
  area: string,
  kind: "main" | "side",
  boss: boolean,
  exits: { kind: string; goesTo: string }[],
): KnowledgeLevel {
  return {
    id,
    name: id,
    area,
    kind,
    exits: exits.map((e) => ({
      kind: e.kind as "normal" | "secret" | "keyhole",
      goesTo: e.goesTo,
    })),
    prerequisites: [],
    rewards: [],
    boss,
    wikiPage: `openwiki/super-mario-world/levels/${id}.md`,
  };
}

const FIXTURE_INDEX: KnowledgeIndex = {
  game: "super-mario-world",
  areas: [
    {
      id: "yoshis-island",
      name: "Yoshi's Island",
      order: 1,
      unlocks: ["donut-plains"],
      prerequisites: [],
      wikiPage: "openwiki/super-mario-world/areas/yoshis-island.md",
    },
    {
      id: "forest-of-illusion",
      name: "Forest of Illusion",
      order: 3,
      unlocks: ["chocolate-island"],
      prerequisites: [],
      wikiPage: "openwiki/super-mario-world/areas/forest-of-illusion.md",
    },
  ],
  levels: [
    level("yoshis-island-1", "yoshis-island", "main", false, [{ kind: "normal", goesTo: "yoshis-island-2" }]),
    level("iggys-castle", "yoshis-island", "main", true, [{ kind: "normal", goesTo: "donut-plains-1" }]),
    level("forest-of-illusion-4", "forest-of-illusion", "main", false, [
      { kind: "normal", goesTo: "forest-of-illusion-4" },
      { kind: "secret", goesTo: "forest-secret-area" },
    ]),
    level("wendys-castle", "forest-of-illusion", "main", true, [{ kind: "normal", goesTo: "chocolate-island-1" }]),
  ],
  switchPalaces: [],
  items: [
    {
      id: "cape-feather",
      name: "Cape Feather",
      effect: "voo planado",
      unlocks: [],
      recommendedFor: ["castelos"],
      wikiPage: "openwiki/super-mario-world/power-ups/cape-feather.md",
    },
  ],
  bosses: [
    {
      id: "iggy",
      name: "Iggy",
      level: "iggys-castle",
      defeatedUnlocks: ["donut-plains"],
      wikiPage: "openwiki/super-mario-world/bosses/iggy.md",
    },
    {
      id: "wendy",
      name: "Wendy",
      level: "wendys-castle",
      defeatedUnlocks: ["chocolate-island-1"],
      wikiPage: "openwiki/super-mario-world/bosses/wendy.md",
    },
  ],
};

function fixtureRegistry(): GameRegistry {
  return new GameRegistry([
    ["super-mario-world", FIXTURE_INDEX],
    ["hollow-knight", { ...FIXTURE_INDEX, game: "hollow-knight" }],
  ]);
}

describe("ProgressionAdvisor (pela seam do barramento)", () => {
  let bus: EventBusService;
  let recommendations: RecommendationView[];

  beforeEach(() => {
    recommendations = [];
    bus = new EventBusDouble();
    new ProgressionAdvisorService(bus, fixtureRegistry());
    bus.subscribe("game/recommendations", (e) => {
      const data = e.data as unknown as Omit<RecommendationView, "sessionId">;
      recommendations.push({ ...data, game: e.game, sessionId: e.sessionId });
    });
  });

  it("detecta o gating: o loop da Forest of Illusion aponta a saída secreta", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 1, { area: "forest-of-illusion" }),
    );
    bus.publish(
      makeEvent(GAME_TOPIC.levelCompleted, "s1", 2, {
        level: "forest-of-illusion-4",
        exit: "normal",
        durationMs: 60_000,
      }),
    );

    const gating = recommendations.at(-1);
    expect(gating?.source).toBe("progression-advisor");
    expect(gating?.message).toContain("não progride");
    expect(gating?.evidence.wikiPage).toContain(
      "forest-of-illusion-4",
    );
  });

  it("sugere o power-up do contexto: boss_engaged em castelo pede a Cape", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.bossEngaged, "s1", 2, {
        boss: "wendy",
        level: "wendys-castle",
      }),
    );

    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]?.message).toContain("Cape Feather");
    expect(recommendations[0]?.evidence.wikiPage).toContain("cape-feather");
  });

  it("emite no máximo 1 recomendação por gatilho (sem duplicação)", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 1, { area: "yoshis-island" }),
    );
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 2, { area: "yoshis-island" }),
    );

    const objetivos = recommendations.filter((r) =>
      r.message.includes("objetivo"),
    );
    expect(objetivos.length).toBeLessThanOrEqual(1);
  });

  it("propaga o game da sessão na recomendação (default super-mario-world)", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.bossEngaged, "s1", 2, {
        boss: "wendy",
        level: "wendys-castle",
      }),
    );
    expect(recommendations[0]?.game).toBe("super-mario-world");

    bus.publish(
      makeEvent(
        GAME_TOPIC.bossEngaged,
        "s1",
        3,
        { boss: "wendy", level: "wendys-castle" },
        "hollow-knight",
      ),
    );
    expect(recommendations.at(-1)?.game).toBe("hollow-knight");
  });

  it("ignora jogo desconhecido com log, sem publicar recomendação", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    bus.publish(
      makeEvent(
        GAME_TOPIC.bossEngaged,
        "s1",
        1,
        { boss: "wendy", level: "wendys-castle" },
        "jogo-inexistente",
      ),
    );
    expect(recommendations).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("jogo-inexistente"),
    );
    warn.mockRestore();
  });
});

function makeEvent<T extends GameTopic>(
  topic: T,
  sessionId: string,
  ts: number,
  data: Record<string, unknown> = {},
  game?: string,
): GameEvent<T> {
  return { type: topic, game, sessionId, ts, data } as unknown as GameEvent<T>;
}

export type { PlayerProfile };
