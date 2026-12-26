import { describe, expect, it } from "vitest";
import {
  emptyWorldState,
  observeWorld,
  progressionRecommendation,
} from "../src/domain/progression/progression-rules.js";
import { loadGameRegistry } from "../src/infrastructure/knowledge/knowledge-loader.js";

describe("observeWorld", () => {
  it("acumula item_acquired no estado da sessão, sem duplicar", () => {
    let state = emptyWorldState("s1", "casual", "hollow-knight");
    state = observeWorld(state, {
      type: "game/telemetry/item_acquired",
      ts: 1,
      data: { item: "mothwing-cloak" },
    });
    state = observeWorld(state, {
      type: "game/telemetry/item_acquired",
      ts: 2,
      data: { item: "mothwing-cloak" },
    });
    state = observeWorld(state, {
      type: "game/telemetry/item_acquired",
      ts: 3,
      data: { item: "lumafly-lantern" },
    });

    expect(state.itemsAcquired).toEqual([
      "mothwing-cloak",
      "lumafly-lantern",
    ]);
  });

  it("limpa bossEngaged ao concluir o level engajado e retoma o próximo objetivo", () => {
    const definition = loadGameRegistry("openwiki").definition("hollow-knight");
    expect(definition).toBeDefined();
    if (definition === undefined) return;

    let state = emptyWorldState(
      "s1",
      "casual",
      "hollow-knight",
      definition.progression.initialArea,
    );
    state = observeWorld(state, {
      type: "game/telemetry/level_completed",
      ts: 1,
      data: { level: "false-knight-arena", exit: "normal", durationMs: 90_000 },
    });
    state = observeWorld(state, {
      type: "game/telemetry/level_completed",
      ts: 1,
      data: { level: "hornet-arena", exit: "normal", durationMs: 90_000 },
    });
    state = observeWorld(state, {
      type: "game/telemetry/area_entered",
      ts: 1,
      data: { area: "fungal-wastes" },
    });
    state = observeWorld(state, {
      type: "game/telemetry/item_acquired",
      ts: 2,
      data: { item: "mothwing-cloak" },
    });
    state = observeWorld(state, {
      type: "game/telemetry/boss_engaged",
      ts: 3,
      data: { boss: "mantis-lords", level: "mantis-lords-arena" },
    });
    expect(progressionRecommendation(definition, state)?.message).toContain(
      "Mantis Claw",
    );

    state = observeWorld(state, {
      type: "game/telemetry/level_completed",
      ts: 4,
      data: {
        level: "mantis-lords-arena",
        exit: "normal",
        durationMs: 90_000,
      },
    });
    expect(state.bossEngaged).toBeUndefined();
    const rec = progressionRecommendation(definition, state);
    expect(rec?.message).toContain("Próximo objetivo");
    expect(rec?.message).toContain("City of Tears");
  });

  it("gate da demo do Hollow Knight sobre o índice real da wiki aponta a página do item", () => {
    const definition = loadGameRegistry("openwiki").definition("hollow-knight");
    expect(definition).toBeDefined();
    if (definition === undefined) return;

    let state = emptyWorldState(
      "s1",
      "casual",
      "hollow-knight",
      definition.progression.initialArea,
    );
    expect(state.currentArea).toBe("forgotten-crossroads");

    state = observeWorld(state, {
      type: "game/telemetry/area_entered",
      ts: 1,
      data: { area: "crystal-peak" },
    });
    const rec = progressionRecommendation(definition, state);
    expect(rec?.message).toContain("Lumafly Lantern");
    expect(rec?.evidence.wikiPage).toBe(
      "openwiki/hollow-knight/items/lumafly-lantern.md",
    );
  });
});
