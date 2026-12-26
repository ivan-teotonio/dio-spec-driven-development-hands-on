import "reflect-metadata";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  areasInOrder,
  levelById,
  levelsByArea,
  type KnowledgeIndex,
} from "../src/domain/knowledge/knowledge-index.js";
import {
  discoverGameSlugs,
  KnowledgeLoaderError,
  loadGameRegistry,
  loadKnowledge,
  validateWiki,
  WikiValidationError,
} from "../src/infrastructure/knowledge/knowledge-loader.js";
import { parseSchemaManifest } from "../src/infrastructure/knowledge/wiki-schema.js";

const LEVEL_ROW =
  "| `level` | `id`, `name`, `area`, `kind`, `exits`, `prerequisites`, `rewards`, `boss` | nó de progressão |";

function schema(rows: string[]): string {
  return [
    "# Schema de teste",
    "",
    "| `type` | Campos obrigatórios | Papel |",
    "|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

const FIXTURE_LEVEL = (): string => [
  "---",
  "sources:",
  "  - resource: repo://fixture",
  "---",
  "",
  "```yaml",
  "type: level",
  "id: forest-of-illusion-4",
  "name: Forest of Illusion 4",
  "area: forest-of-illusion",
  "kind: main",
  "exits:",
  "  - kind: normal",
  "    goes-to: forest-of-illusion-4",
  "  - kind: secret",
  "    goes-to: forest-secret-area",
  "prerequisites: [forest-of-illusion-3]",
  "rewards: []",
  "boss: false",
  "```",
  "",
  "A saída normal da Forest of Illusion 4 não progride.",
].join("\n");

function itemPage(id: string, withEffect = true): string {
  return [
    "---",
    "sources:",
    "  - resource: repo://fixture",
    "---",
    "",
    "```yaml",
    "type: item",
    `id: ${id}`,
    `name: ${id}`,
    ...(withEffect ? ["effect: ilumina passagens"] : []),
    "```",
    "",
  ].join("\n");
}

let fixtureRootDir: string | undefined;

function fixtureRoot(): string {
  fixtureRootDir = mkdtempSync(join(tmpdir(), "wiki-fixture-"));
  return fixtureRootDir;
}

function writeSchema(
  root: string,
  slug: string,
  rows: string[] = [LEVEL_ROW],
): void {
  const gameDir = join(root, slug);
  mkdirSync(gameDir, { recursive: true });
  writeFileSync(join(gameDir, "schema.md"), schema(rows));
}

function writePage(
  root: string,
  slug: string,
  dir: string,
  file: string,
  body: string,
): void {
  const dirPath = join(root, slug, dir);
  mkdirSync(dirPath, { recursive: true });
  writeFileSync(join(dirPath, file), body);
}

afterEach(() => {
  if (fixtureRootDir) rmSync(fixtureRootDir, { recursive: true, force: true });
  fixtureRootDir = undefined;
});

describe("parseSchemaManifest", () => {
  it("extrai tipos e campos obrigatórios da tabela do schema.md", () => {
    const manifest = parseSchemaManifest(
      schema([
        LEVEL_ROW,
        "| `item` | `id`, `name`, `effect`, `recommended-for` | item |",
      ]),
    );
    expect(manifest.level).toEqual([
      "id",
      "name",
      "area",
      "kind",
      "exits",
      "prerequisites",
      "rewards",
      "boss",
    ]);
    expect(manifest.item).toEqual([
      "id",
      "name",
      "effect",
      "recommendedFor",
    ]);
  });

  it("rejeita schema sem tabela de tipos", () => {
    expect(() => parseSchemaManifest("# Sem tabela\n", "schema.md")).toThrowError(
      /manifesto de tipos ausente/,
    );
  });
});

describe("loadKnowledge (fixtures)", () => {
  it("monta o índice a partir das páginas do jogo e responde consultas", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    writePage(root, "jogo-teste", "levels", "forest-of-illusion-4.md", FIXTURE_LEVEL());
    const index: KnowledgeIndex = loadKnowledge("jogo-teste", root);

    expect(index.game).toBe("jogo-teste");
    const nivel = levelById(index, "forest-of-illusion-4");
    expect(nivel?.area).toBe("forest-of-illusion");
    expect(levelsByArea(index, "forest-of-illusion")).toHaveLength(1);
    expect(
      nivel?.wikiPage.endsWith("/jogo-teste/levels/forest-of-illusion-4.md"),
    ).toBe(true);
  });

  it("normaliza chaves kebab-case para camelCase no índice", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    writePage(root, "jogo-teste", "levels", "forest-of-illusion-4.md", FIXTURE_LEVEL());
    const index: KnowledgeIndex = loadKnowledge("jogo-teste", root);

    const nivel = levelById(index, "forest-of-illusion-4");
    expect(nivel?.exits[0]).toEqual({
      kind: "normal",
      goesTo: "forest-of-illusion-4",
    });
    expect(nivel?.exits[1]?.kind).toBe("secret");
  });

  it("derruba o load com arquivo + campo quando o campo obrigatório falta", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    const semNome = FIXTURE_LEVEL().replace("name: Forest of Illusion 4\n", "");
    writePage(root, "jogo-teste", "levels", "quebrada.md", semNome);

    expect(() => loadKnowledge("jogo-teste", root)).toThrowError(
      /quebrada\.md.*campo obrigatório "name" ausente/,
    );
  });

  it("usa o schema do jogo para exigir campos (não apenas um manifesto fixo)", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste", [
      LEVEL_ROW,
      "| `item` | `id`, `name`, `effect` | item |",
    ]);
    writePage(root, "jogo-teste", "items", "lanterna.md", itemPage("lanterna", false));

    expect(() => loadKnowledge("jogo-teste", root)).toThrowError(
      /lanterna\.md.*campo obrigatório "effect" ausente/,
    );
  });

  it("derruba o load quando o type não está declarado no schema do jogo", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    const pagina = FIXTURE_LEVEL().replace("type: level", "type: power-up");
    writePage(root, "jogo-teste", "levels", "tipo-errado.md", pagina);

    expect(() => loadKnowledge("jogo-teste", root)).toThrowError(
      /tipo-errado\.md.*não declarado no schema/,
    );
  });

  it("derruba o load quando a página não tem bloco de dados", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    writePage(root, "jogo-teste", "levels", "sem-bloco.md", "# Só prosa, sem yaml\n");
    writePage(root, "jogo-teste", "levels", "ok.md", FIXTURE_LEVEL());

    expect(() => loadKnowledge("jogo-teste", root)).toThrowError(
      /sem-bloco\.md.*bloco de dados/,
    );
  });

  it("exige fontes (provenance) em toda página de entidade", () => {
    const root = fixtureRoot();
    writeSchema(root, "jogo-teste");
    const semFontes = FIXTURE_LEVEL().replace(
      "---\nsources:\n  - resource: repo://fixture\n---\n\n",
      "",
    );
    writePage(root, "jogo-teste", "levels", "sem-fonte.md", semFontes);

    expect(() => loadKnowledge("jogo-teste", root)).toThrowError(
      /sem-fonte\.md.*fontes obrigatórias/,
    );
  });

  it("exige schema.md no diretório do jogo", () => {
    const root = fixtureRoot();
    writePage(root, "sem-schema", "levels", "ok.md", FIXTURE_LEVEL());

    expect(() => loadKnowledge("sem-schema", root)).toThrowError(
      /schema\.md ausente/,
    );
  });

  it("rejeita base de conhecimento ausente", () => {
    const root = fixtureRoot();
    expect(() => loadKnowledge("jogo-inexistente", root)).toThrowError(
      /ausente/,
    );
  });
});

describe("descoberta multi-jogo e validação", () => {
  function twoGameRoot(): string {
    const root = fixtureRoot();
    writeSchema(root, "game-a", [LEVEL_ROW]);
    writePage(root, "game-a", "levels", "forest-of-illusion-4.md", FIXTURE_LEVEL());
    writeSchema(root, "game-b", [
      "| `item` | `id`, `name`, `effect` | item |",
    ]);
    writePage(root, "game-b", "items", "lanterna.md", itemPage("lanterna"));
    return root;
  }

  it("descobre todos os diretórios de jogo com schema.md", () => {
    const root = twoGameRoot();
    mkdirSync(join(root, "sem-schema"));
    expect(discoverGameSlugs(root)).toEqual(["game-a", "game-b"]);
  });

  it("monta o registro slug → KnowledgeIndex para cada jogo", () => {
    const registry = loadGameRegistry(twoGameRoot());

    expect(registry.slugs()).toEqual(["game-a", "game-b"]);
    expect(registry.has("game-a")).toBe(true);
    expect(registry.get("game-a")?.levels.map((l) => l.id)).toEqual([
      "forest-of-illusion-4",
    ]);
    expect(registry.get("game-b")?.items.map((i) => i.id)).toEqual([
      "lanterna",
    ]);
    expect(registry.get("game-b")?.game).toBe("game-b");
    expect(registry.get("desconhecido")).toBeUndefined();
  });

  it("falha rápido se qualquer jogo do registro estiver inválido", () => {
    const root = twoGameRoot();
    writePage(root, "game-b", "items", "quebrado.md", itemPage("quebrado", false));

    expect(() => loadGameRegistry(root)).toThrowError(
      /jogo "game-b" inválido.*quebrado\.md.*campo obrigatório "effect" ausente/,
    );
  });

  it("valida todos os jogos descobertos pelo próprio schema", () => {
    const root = twoGameRoot();
    expect(validateWiki(root)).toEqual({ games: ["game-a", "game-b"], pages: 2 });
  });

  it("a validação de wiki rejeita página fora do schema do próprio jogo", () => {
    const root = twoGameRoot();
    writePage(root, "game-b", "items", "fora.md", FIXTURE_LEVEL());

    let error: unknown;
    try {
      validateWiki(root);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(WikiValidationError);
    expect((error as WikiValidationError).failures.join("\n")).toMatch(
      /fora\.md.*não declarado no schema/,
    );
  });

  it("rejeita schema.md sem manifesto na validação", () => {
    const root = fixtureRoot();
    mkdirSync(join(root, "game-sem-schema"), { recursive: true });
    writeFileSync(join(root, "game-sem-schema", "schema.md"), "# vazio\n");

    expect(() => validateWiki(root)).toThrowError(WikiValidationError);
  });
});

describe("loadKnowledge — integração com as páginas reais de Hollow Knight", () => {
  const index: KnowledgeIndex = loadKnowledge("hollow-knight", "openwiki");

  it("carrega o recorte curado pelo schema próprio do jogo", () => {
    expect(index.game).toBe("hollow-knight");
    expect(areasInOrder(index).map((a) => a.id)).toEqual([
      "forgotten-crossroads",
      "greenpath",
      "fungal-wastes",
      "city-of-tears",
      "crystal-peak",
    ]);
    expect(index.items).toHaveLength(5);
    expect(index.bosses).toHaveLength(5);
    expect(index.levels).toHaveLength(7);
    expect(index.levels.filter((l) => l.kind === "side").map((l) => l.id)).toEqual(
      ["ancestral-mound", "lake-of-unn"],
    );
    expect(index.switchPalaces).toEqual([]);
  });

  it("declara o gate da demo em area.prerequisites e preserva evidências em items/", () => {
    const crystalPeak = index.areas.find((a) => a.id === "crystal-peak");
    expect(crystalPeak?.prerequisites).toEqual(["lumafly-lantern"]);

    const lantern = index.items.find((i) => i.id === "lumafly-lantern");
    expect(lantern?.unlocks).toContain("crystal-peak");
    expect(lantern?.recommendedFor).toContain("crystal-guardian");
    expect(lantern?.wikiPage).toBe(
      "openwiki/hollow-knight/items/lumafly-lantern.md",
    );

    const claw = index.items.find((i) => i.id === "mantis-claw");
    expect(claw?.recommendedFor).toEqual(["fungal-wastes", "mantis-lords"]);
  });

  it("associa cada boss ao level do índice e mapeia o nome canônico level", () => {
    const guardian = index.bosses.find((b) => b.id === "crystal-guardian");
    expect(guardian?.level).toBe("crystal-guardian-arena");
    expect(guardian?.wikiPage).toBe(
      "openwiki/hollow-knight/bosses/crystal-guardian.md",
    );

    const level = levelById(index, "crystal-guardian-arena");
    expect(level?.area).toBe("crystal-peak");
    expect(level?.kind).toBe("main");
    expect(level?.boss).toBe(true);
  });

  it("registra todos os jogos descobertos em openwiki/", () => {
    const registry = loadGameRegistry("openwiki");
    expect(registry.slugs()).toEqual(["hollow-knight", "super-mario-world"]);
    expect(registry.get("hollow-knight")?.items).toHaveLength(5);
    expect(registry.get("super-mario-world")?.areas).toHaveLength(6);
  });
});

describe("loadKnowledge — integração com as páginas reais de SMW", () => {
  const index: KnowledgeIndex = loadKnowledge(
    "super-mario-world",
    "openwiki",
  );

  it("carrega o mundo curado completo", () => {
    expect(index.areas).toHaveLength(6);
    expect(index.levels.length).toBeGreaterThanOrEqual(20);
    expect(index.items).toHaveLength(3);
    expect(index.bosses).toHaveLength(5);
    expect(index.switchPalaces.length).toBeGreaterThanOrEqual(2);
  });

  it("mapeia itens e bosses para o modelo canônico preservando as evidências de SMW", () => {
    const cape = index.items.find((item) => item.id === "cape-feather");
    expect(cape?.wikiPage).toBe(
      "openwiki/super-mario-world/power-ups/cape-feather.md",
    );
    expect(cape?.unlocks).toEqual([]);
    expect(cape?.recommendedFor).toContain("castelos");

    const iggy = index.bosses.find((boss) => boss.id === "iggy");
    expect(iggy?.level).toBe("iggys-castle");
    expect(iggy?.wikiPage).toBe("openwiki/super-mario-world/bosses/iggy.md");
    expect(index.areas.every((area) => Array.isArray(area.prerequisites))).toBe(true);
  });

  it("responde o gating canônico validado na Super Mario Wiki", () => {
    const foi4 = levelById(index, "forest-of-illusion-4");
    expect(
      foi4?.exits.some(
        (e) => e.kind === "secret" && e.goesTo === "forest-secret-area",
      ),
    ).toBe(true);

    const dsh = levelById(index, "donut-secret-house");
    expect(
      dsh?.exits.some((e) => e.kind === "secret" && e.goesTo === "star-world-1"),
    ).toBe(true);

    const vgh = levelById(index, "valley-ghost-house");
    expect(
      vgh?.exits.some((e) => e.kind === "secret" && e.goesTo === "larrys-castle"),
    ).toBe(true);
  });

  it("ordena as áreas pelo progresso do caminho principal", () => {
    const ordem = areasInOrder(index).map((a) => a.id);
    expect(ordem[0]).toBe("yoshis-island");
    expect(ordem.at(-1)).toBe("star-road");
  });
});
