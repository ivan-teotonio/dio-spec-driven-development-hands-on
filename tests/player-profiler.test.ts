import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GAME_TOPIC,
  type GameEvent,
  type GameTopic,
} from "../src/domain/events/game-events.js";
import { GameRegistry } from "../src/domain/knowledge/game-registry.js";
import { type KnowledgeIndex } from "../src/domain/knowledge/knowledge-index.js";
import { EventBusService } from "../src/application/event-bus/event-bus.service.js";
import { PlayerProfilerService } from "../src/application/profiler/player-profiler.service.js";
import { EventBusDouble } from "./helpers/event-bus-double.js";

interface ProfileChangedView {
  profile: string;
  confidence: number;
  signals: string[];
  game?: string | undefined;
  sessionId: string;
}

function makeEvent<T extends GameTopic>(
  topic: T,
  sessionId: string,
  ts: number,
  data: Record<string, unknown> = {},
  game?: string,
): GameEvent<T> {
  return { type: topic, game, sessionId, ts, data } as unknown as GameEvent<T>;
}

function publishLevel(
  bus: EventBusService,
  sessionId: string,
  ts: number,
  level: string,
  durationMs: number,
  exit: "normal" | "secret" | "keyhole" = "normal",
  game?: string,
): void {
  bus.publish(makeEvent(GAME_TOPIC.levelStarted, sessionId, ts, { level }, game));
  bus.publish(
    makeEvent(
      GAME_TOPIC.levelCompleted,
      sessionId,
      ts + durationMs,
      {
        level,
        exit,
        durationMs,
      },
      game,
    ),
  );
}

function emptyIndex(game: string): KnowledgeIndex {
  return {
    game,
    areas: [],
    levels: [],
    switchPalaces: [],
    items: [],
    bosses: [],
  };
}

function fixtureRegistry(): GameRegistry {
  return new GameRegistry([
    ["super-mario-world", emptyIndex("super-mario-world")],
    ["hollow-knight", emptyIndex("hollow-knight")],
  ]);
}

describe("PlayerProfiler (pela seam do barramento)", () => {
  let bus: EventBusService;
  let profiles: ProfileChangedView[];

  beforeEach(() => {
    profiles = [];
    bus = new EventBusDouble();
    new PlayerProfilerService(bus, fixtureRegistry());
    bus.subscribe("game/profile_changed", (e) => {
      const data = e.data as unknown as Omit<ProfileChangedView, "sessionId">;
      profiles.push({ ...data, game: e.game, sessionId: e.sessionId });
    });
  });

  it("não infere antes do bootstrap de 5 eventos de telemetria", () => {
    for (let i = 0; i < 4; i++) {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "s1", i, { area: "yoshis-island" }),
      );
    }
    expect(profiles).toHaveLength(0);
  });

  it("classifica casual no default (sem segredos, níveis longos)", () => {
    publishLevel(bus, "s1", 0, "yoshis-island-1", 120_000);
    publishLevel(bus, "s1", 150_000, "yoshis-island-2", 130_000);
    publishLevel(bus, "s1", 300_000, "yoshis-island-3", 140_000);
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 450_000, {
        area: "yoshis-island",
      }),
    );

    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.profile).toBe("casual");
    expect(profiles[0]?.confidence).toBe(1);
  });

  it("classifica speedrunner com níveis rápidos e zero segredos", () => {
    for (let i = 0; i < 3; i++) {
      publishLevel(bus, "s1", i * 40_000, `yoshis-island-${i + 1}`, 30_000);
    }
    bus.publish(
      makeEvent(GAME_TOPIC.levelCompleted, "s1", 130_000, {
        level: "yoshis-island-4",
        exit: "normal",
        durationMs: 40_000,
      }),
    );

    expect(profiles.at(-1)?.profile).toBe("speedrunner");
    expect(profiles.at(-1)?.confidence).toBe(1);
  });

  it("classifica completionist com secret exits suficientes", () => {
    publishLevel(bus, "s1", 0, "yoshis-island-1", 120_000, "secret");
    publishLevel(bus, "s1", 150_000, "yoshis-island-2", 130_000, "keyhole");
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 300_000, {
        area: "donut-plains",
      }),
    );

    expect(profiles.at(-1)?.profile).toBe("completionist");
    expect(profiles.at(-1)?.confidence).toBe(0.5);
  });

  it("prioriza speedrunner: rápido com segredos não é speedrunner", () => {
    for (let i = 0; i < 3; i++) {
      publishLevel(
        bus,
        "s1",
        i * 40_000,
        `yoshis-island-${i + 1}`,
        30_000,
        "secret",
      );
    }
    bus.publish(
      makeEvent(GAME_TOPIC.levelCompleted, "s1", 130_000, {
        level: "yoshis-island-4",
        exit: "normal",
        durationMs: 40_000,
      }),
    );

    expect(profiles.at(-1)?.profile).toBe("completionist");
  });

  it("propaga o game no profile_changed e usa super-mario-world quando ausente", () => {
    publishLevel(bus, "s1", 0, "yoshis-island-1", 120_000);
    publishLevel(bus, "s1", 150_000, "yoshis-island-2", 130_000);
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 300_000, {
        area: "yoshis-island",
      }),
    );

    expect(profiles.at(-1)?.game).toBe("super-mario-world");

    for (let i = 0; i < 5; i++) {
      bus.publish(
        makeEvent(
          GAME_TOPIC.areaEntered,
          "s2",
          i,
          { area: "forgotten-crossroads" },
          "hollow-knight",
        ),
      );
    }
    expect(profiles.at(-1)?.game).toBe("hollow-knight");
  });

  it("isola sessões homônimas de jogos diferentes", () => {
    for (let i = 0; i < 3; i++) {
      bus.publish(
        makeEvent(GAME_TOPIC.areaEntered, "s1", i, { area: "yoshis-island" }),
      );
    }
    for (let i = 0; i < 2; i++) {
      bus.publish(
        makeEvent(
          GAME_TOPIC.areaEntered,
          "s1",
          i,
          { area: "forgotten-crossroads" },
          "hollow-knight",
        ),
      );
    }
    expect(profiles).toHaveLength(0);

    for (let i = 0; i < 3; i++) {
      bus.publish(
        makeEvent(
          GAME_TOPIC.areaEntered,
          "s1",
          10 + i,
          { area: "forgotten-crossroads" },
          "hollow-knight",
        ),
      );
    }
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.game).toBe("hollow-knight");
    expect(profiles[0]?.sessionId).toBe("s1");
  });

  it("ignora jogo desconhecido com log, sem publicar perfil", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 5; i++) {
      bus.publish(
        makeEvent(
          GAME_TOPIC.areaEntered,
          "s1",
          i,
          { area: "forgotten-crossroads" },
          "jogo-inexistente",
        ),
      );
    }
    expect(profiles).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("jogo-inexistente"),
    );
    warn.mockRestore();
  });
});
