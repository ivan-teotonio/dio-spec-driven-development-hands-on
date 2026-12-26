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

function hollowKnightFixtureIndex(): KnowledgeIndex {
  const hkLevel = (id: string, area: string): KnowledgeLevel => ({
    id,
    name: id,
    area,
    kind: "main",
    exits: [],
    prerequisites: [],
    rewards: [],
    boss: true,
    wikiPage: `openwiki/hollow-knight/levels/${id}.md`,
  });
  return {
    game: "hollow-knight",
    areas: [
      {
        id: "forgotten-crossroads",
        name: "Forgotten Crossroads",
        order: 1,
        unlocks: ["greenpath"],
        prerequisites: [],
        wikiPage: "openwiki/hollow-knight/areas/forgotten-crossroads.md",
      },
      {
        id: "greenpath",
        name: "Greenpath",
        order: 2,
        unlocks: ["fungal-wastes"],
        prerequisites: [],
        wikiPage: "openwiki/hollow-knight/areas/greenpath.md",
      },
      {
        id: "fungal-wastes",
        name: "Fungal Wastes",
        order: 3,
        unlocks: [],
        prerequisites: ["mothwing-cloak"],
        wikiPage: "openwiki/hollow-knight/areas/fungal-wastes.md",
      },
      {
        id: "city-of-tears",
        name: "City of Tears",
        order: 4,
        unlocks: [],
        prerequisites: ["city-crest"],
        wikiPage: "openwiki/hollow-knight/areas/city-of-tears.md",
      },
      {
        id: "crystal-peak",
        name: "Crystal Peak",
        order: 5,
        unlocks: [],
        prerequisites: ["lumafly-lantern"],
        wikiPage: "openwiki/hollow-knight/areas/crystal-peak.md",
      },
    ],
    levels: [
      hkLevel("false-knight-arena", "forgotten-crossroads"),
      hkLevel("hornet-arena", "greenpath"),
      hkLevel("mantis-lords-arena", "fungal-wastes"),
      hkLevel("soul-master-arena", "city-of-tears"),
      hkLevel("crystal-guardian-arena", "crystal-peak"),
    ],
    switchPalaces: [],
    items: [
      {
        id: "lumafly-lantern",
        name: "Lumafly Lantern",
        effect: "ilumina passagens escuras",
        unlocks: ["crystal-peak"],
        recommendedFor: ["crystal-peak", "crystal-guardian"],
        wikiPage: "openwiki/hollow-knight/items/lumafly-lantern.md",
      },
      {
        id: "mantis-claw",
        name: "Mantis Claw",
        effect: "permite agarrar e saltar das paredes",
        unlocks: [],
        recommendedFor: ["fungal-wastes", "mantis-lords"],
        wikiPage: "openwiki/hollow-knight/items/mantis-claw.md",
      },
    ],
    bosses: [
      {
        id: "false-knight",
        name: "False Knight",
        level: "false-knight-arena",
        defeatedUnlocks: [],
        wikiPage: "openwiki/hollow-knight/bosses/false-knight.md",
      },
    ],
  };
}

function fixtureRegistry(): GameRegistry {
  return new GameRegistry([
    ["super-mario-world", FIXTURE_INDEX],
    ["hollow-knight", hollowKnightFixtureIndex()],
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

  describe("Hollow Knight (regras determinísticas genéricas)", () => {
    const HK = "hollow-knight";

    it("gating: entrar em crystal-peak sem lumafly-lantern recomenda o item e sua página", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "hk1", 1, { area: "crystal-peak" }, HK),
      );

      expect(recommendations).toHaveLength(1);
      const rec = recommendations[0];
      expect(rec?.game).toBe(HK);
      expect(rec?.message).toContain("Crystal Peak");
      expect(rec?.message).toContain("Lumafly Lantern");
      expect(rec?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/items/lumafly-lantern.md",
      );
    });

    it("gating some após o item ser adquirido e o motor volta ao próximo objetivo", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "hk1", 1, { area: "crystal-peak" }, HK),
      );
      expect(recommendations.at(-1)?.message).toContain("Lumafly Lantern");

      bus.publish(
        makeEvent(
          GAME_TOPIC.itemAcquired,
          "hk1",
          2,
          { item: "lumafly-lantern" },
          HK,
        ),
      );
      expect(recommendations.at(-1)?.message).toContain("Próximo objetivo");
      expect(recommendations.at(-1)?.message).toContain("Forgotten Crossroads");
      expect(recommendations.at(-1)?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/areas/forgotten-crossroads.md",
      );
    });

    it("preparo: boss_engaged recomenda item com recommended-for compatível com boss/level/área", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.bossEngaged, "hk1", 1, {
          boss: "mantis-lords",
          level: "mantis-lords-arena",
        }, HK),
      );

      expect(recommendations).toHaveLength(1);
      expect(recommendations[0]?.message).toContain("Mantis Claw");
      expect(recommendations[0]?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/items/mantis-claw.md",
      );

      bus.publish(
        makeEvent(GAME_TOPIC.bossEngaged, "hk2", 1, {
          boss: "crystal-guardian",
          level: "crystal-guardian-arena",
        }, HK),
      );
      expect(recommendations.at(-1)?.message).toContain("Lumafly Lantern");
      expect(recommendations.at(-1)?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/items/lumafly-lantern.md",
      );
    });

    it("próximo objetivo é a primeira área por order sem boss derrotado e avança ao concluir a arena", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "hk1", 1, { area: "greenpath" }, HK),
      );
      expect(recommendations.at(-1)?.message).toContain("Forgotten Crossroads");
      expect(recommendations.at(-1)?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/areas/forgotten-crossroads.md",
      );

      bus.publish(
        makeEvent(
          GAME_TOPIC.levelCompleted,
          "hk1",
          2,
          { level: "false-knight-arena", exit: "normal", durationMs: 90_000 },
          HK,
        ),
      );
      expect(recommendations.at(-1)?.message).toContain("Greenpath");
      expect(recommendations.at(-1)?.evidence.wikiPage).toBe(
        "openwiki/hollow-knight/areas/greenpath.md",
      );
    });

    it("prioridade gating > preparo > objetivo e no máximo 1 recomendação por gatilho", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "hk1", 1, { area: "crystal-peak" }, HK),
      );
      bus.publish(
        makeEvent(GAME_TOPIC.bossEngaged, "hk1", 2, {
          boss: "crystal-guardian",
          level: "crystal-guardian-arena",
        }, HK),
      );

      expect(recommendations).toHaveLength(1);
      expect(recommendations[0]?.message).toContain("Para entrar em Crystal Peak");
      expect(recommendations[0]?.message).not.toContain("Boss em");
    });

    it("isola estado e recomendações de sessões homônimas em jogos diferentes", () => {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "same", 1, { area: "yoshis-island" }),
      );
      bus.publish(
        makeEvent(
          GAME_TOPIC.areaEntered,
          "same",
          2,
          { area: "crystal-peak" },
          HK,
        ),
      );

      expect(recommendations).toHaveLength(2);
      expect(recommendations[0]?.game).toBe("super-mario-world");
      expect(recommendations[1]?.game).toBe(HK);
      expect(recommendations[1]?.evidence.wikiPage).toContain(
        "openwiki/hollow-knight/",
      );
    });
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
