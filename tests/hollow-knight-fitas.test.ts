import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GAME_TOPIC,
  type GameEvent,
} from "../src/domain/events/game-events.js";
import { loadGameRegistry } from "../src/infrastructure/knowledge/knowledge-loader.js";
import { PlayerProfilerService } from "../src/application/profiler/player-profiler.service.js";
import { ProgressionAdvisorService } from "../src/application/advisor/progression-advisor.service.js";
import { parseFita, runPlaythrough } from "../src/game/playthrough-runner.js";
import { EventBusDouble } from "./helpers/event-bus-double.js";

interface ProfileView {
  profile: string;
  confidence: number;
  signals: string[];
}

interface RecommendationView {
  source: string;
  profile: string;
  message: string;
  evidence: { wikiPage: string };
  game?: string | undefined;
  sessionId: string;
}

interface RunResult {
  profiles: ProfileView[];
  recommendations: RecommendationView[];
  published: GameEvent[];
}

async function runFita(name: string): Promise<RunResult> {
  const path = join(
    process.cwd(),
    "src",
    "game",
    "fitas",
    "hollow-knight",
    `${name}.json`,
  );
  const fita = parseFita(readFileSync(path, "utf8"));
  expect(fita.game).toBe("hollow-knight");

  const bus = new EventBusDouble();
  const registry = loadGameRegistry("openwiki");
  new PlayerProfilerService(bus, registry);
  new ProgressionAdvisorService(bus, registry);

  const profiles: ProfileView[] = [];
  const recommendations: RecommendationView[] = [];
  bus.subscribe(GAME_TOPIC.profileChanged, (e) => {
    profiles.push(e.data as unknown as ProfileView);
  });
  bus.subscribe(GAME_TOPIC.recommendations, (e) => {
    const data = e.data as unknown as Omit<RecommendationView, "game" | "sessionId">;
    recommendations.push({
      ...data,
      game: e.game,
      sessionId: e.sessionId,
    });
  });

  const published = await runPlaythrough(fita, bus, { speed: 0 });
  return { profiles, recommendations, published };
}

describe.each([
  ["casual", "casual"],
  ["completionist", "completionist"],
  ["speedrunner", "speedrunner"],
])("fita do Hollow Knight — %s", (fita, expectedProfile) => {
  it(`infere o perfil ${expectedProfile} e emite recomendações do jogo com evidência no prefixo do HK`, async () => {
    const { profiles, recommendations, published } = await runFita(fita);

    expect(published.length).toBeGreaterThanOrEqual(15);
    expect(published.every((e) => e.game === "hollow-knight")).toBe(true);
    expect(published.some((e) => e.type === GAME_TOPIC.itemAcquired)).toBe(true);
    expect(
      published.some(
        (e) =>
          e.type === GAME_TOPIC.levelCompleted &&
          (e.data as { level?: string }).level?.endsWith("-arena"),
      ),
    ).toBe(true);

    expect(profiles.length).toBeGreaterThanOrEqual(1);
    expect(profiles.at(-1)?.profile).toBe(expectedProfile);
    expect(profiles.at(-1)?.signals.length).toBeGreaterThan(0);

    expect(recommendations.length).toBeGreaterThanOrEqual(3);
    expect(
      recommendations.every((r) => r.game === "hollow-knight"),
    ).toBe(true);
    expect(
      recommendations.every((r) =>
        r.evidence.wikiPage.startsWith("openwiki/hollow-knight/"),
      ),
    ).toBe(true);
  });

  it("cobre próximo objetivo, preparo de boss e o gate de crystal-peak sem lumafly-lantern", async () => {
    const { recommendations } = await runFita(fita);

    expect(
      recommendations.some((r) => r.message.includes("Próximo objetivo")),
    ).toBe(true);

    const preparation = recommendations.find(
      (r) => r.evidence.wikiPage === "openwiki/hollow-knight/items/mantis-claw.md",
    );
    expect(preparation?.message).toContain("Mantis Claw");

    const gate = recommendations.at(-1);
    expect(gate?.message).toContain("Crystal Peak");
    expect(gate?.message).toContain("Lumafly Lantern");
    expect(gate?.evidence.wikiPage).toBe(
      "openwiki/hollow-knight/items/lumafly-lantern.md",
    );
  });
});
