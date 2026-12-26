import { describe, expect, it } from "vitest";
import {
  emptyWorldState,
  observeWorld,
} from "../src/domain/progression/progression-rules.js";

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
});
