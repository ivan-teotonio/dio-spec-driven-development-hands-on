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
