import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  type KnowledgeArea,
  type KnowledgeBoss,
  type KnowledgeIndex,
  type KnowledgeItem,
  type KnowledgeLevel,
  type KnowledgeSwitchPalace,
} from "../../domain/knowledge/knowledge-index.js";
import { GameRegistry } from "../../domain/knowledge/game-registry.js";
import { loadGameSchema } from "./wiki-schema.js";

export class KnowledgeLoaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeLoaderError";
  }
}

export class WikiValidationError extends Error {
  constructor(readonly failures: string[]) {
    super(`wiki inválida (${failures.length} problema(s))`);
    this.name = "WikiValidationError";
  }
}

const META_PAGES = new Set([
  "INSTRUCTIONS.md",
  "quickstart.md",
  "index.md",
  "schema.md",
  "world-map.md",
]);

const CANONICAL_TYPES = new Set([
  "area",
  "level",
  "switch-palace",
  "power-up",
  "item",
  "boss",
]);

function toCamel(key: string): string {
  return key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[toCamel(key)] = normalizeValue(item);
    }
    return out;
  }
  return value;
}

function normalizeObject(value: Record<string, unknown>): Record<string, unknown> {
  return normalizeValue(value) as Record<string, unknown>;
}

function schemaData(text: string, file: string): Record<string, unknown> {
  const fenced = text.match(/```yaml\n([\s\S]*?)\n```/);
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fenced && !frontmatter?.[1]) {
    throw new KnowledgeLoaderError(
      `${file}: bloco de dados (\`\`\`yaml) ausente`,
    );
  }
  try {
    const dados = (fenced?.[1] !== undefined ? parseYaml(fenced[1]) : {}) as Record<string, unknown>;
    const meta = (frontmatter?.[1] !== undefined ? parseYaml(frontmatter[1]) : {}) as Record<string, unknown>;
    if (dados === null || typeof dados !== "object" || Array.isArray(dados)) {
      throw new Error("o bloco de dados deve ser um mapa");
    }
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) {
      throw new Error("o frontmatter deve ser um mapa");
    }
    return { ...normalizeObject(meta), ...normalizeObject(dados) };
  } catch (error) {
    throw new KnowledgeLoaderError(
      `${file}: YAML inválido (${(error as Error).message})`,
    );
  }
}

function requireFields(
  data: Record<string, unknown>,
  required: readonly string[],
  file: string,
): void {
  for (const field of required) {
    const value = data[field];
    if (value === undefined || value === null || value === "") {
      throw new KnowledgeLoaderError(`${file}: campo obrigatório "${field}" ausente`);
    }
  }
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

interface EntityPage {
  type: string;
  data: Record<string, unknown>;
  wikiPage: string;
}

function wikiPath(...parts: string[]): string {
  return parts.join("/").split(sep).join("/").replace(/\/+/g, "/");
}

function walkEntityFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      out.push(...walkEntityFiles(path));
    } else if (entry.endsWith(".md") && !META_PAGES.has(entry)) {
      out.push(path);
    }
  }
  return out;
}

function readEntityPages(
  gameSlug: string,
  gameDir: string,
  root: string,
): { schema: Record<string, readonly string[]>; pages: EntityPage[] } {
  const schema = loadGameSchema(gameDir, gameSlug);
  const pages: EntityPage[] = [];
  for (const path of walkEntityFiles(gameDir)) {
    const text = readFileSync(path, "utf8");
    const data = schemaData(text, path);
    const type = data["type"];
    if (typeof type !== "string" || !CANONICAL_TYPES.has(type)) {
      throw new KnowledgeLoaderError(
        `${path}: type desconhecido ${JSON.stringify(type)}`,
      );
    }
    if (!(type in schema)) {
      throw new KnowledgeLoaderError(
        `${path}: type "${type}" não declarado no schema.md do jogo`,
      );
    }
    requireFields(data, schema[type] ?? [], path);
    const sources = data.sources;
    if (!Array.isArray(sources) || sources.length === 0) {
      throw new KnowledgeLoaderError(
        `${path}: fontes obrigatórias ("sources") ausentes`,
      );
    }
    const relative = path.slice(gameDir.length + 1).split(sep).join("/");
    pages.push({
      type,
      data: normalizeObject(data),
      wikiPage: wikiPath(root, gameSlug, relative),
    });
  }
  return { schema, pages };
}

function buildIndex(gameSlug: string, pages: EntityPage[]): KnowledgeIndex {
  const entries = (type: string) => pages.filter((p) => p.type === type);

  const areas: KnowledgeArea[] = entries("area").map(({ data, wikiPage }) => ({
    id: String(data.id),
    name: String(data.name),
    order: Number(data.order),
    unlocks: asStringArray(data.unlocks),
    prerequisites: asStringArray(data.prerequisites),
    wikiPage,
  }));

  const levels: KnowledgeLevel[] = entries("level").map(({ data, wikiPage }) => ({
    id: String(data.id),
    name: String(data.name),
    area: String(data.area),
    kind: data.kind === "side" ? "side" : "main",
    exits: Array.isArray(data.exits)
      ? (data.exits as Array<Record<string, unknown>>).map((exit) => ({
          kind: exit.kind as KnowledgeLevel["exits"][number]["kind"],
          goesTo: String(exit.goesTo),
          ...(exit.requirement !== undefined
            ? { requirement: String(exit.requirement) }
            : {}),
        }))
      : [],
    prerequisites: asStringArray(data.prerequisites),
    rewards: asStringArray(data.rewards),
    boss: Boolean(data.boss),
    wikiPage,
  }));

  const switchPalaces: KnowledgeSwitchPalace[] = entries("switch-palace").map(
    ({ data }) => ({
      id: String(data.id),
      name: String(data.name),
      unlocks: asStringArray(data.unlocks),
    }),
  );

  const items: KnowledgeItem[] = [
    ...entries("power-up"),
    ...entries("item"),
  ].map(({ data, wikiPage }) => ({
    id: String(data.id),
    name: String(data.name),
    effect: String(data.effect ?? ""),
    unlocks: asStringArray(data.unlocks),
    recommendedFor: asStringArray(data.recommendedFor),
    wikiPage,
  }));

  const bosses: KnowledgeBoss[] = entries("boss").map(({ data, wikiPage }) => ({
    id: String(data.id),
    name: String(data.name),
    level: String(data.level ?? data.castle),
    defeatedUnlocks: asStringArray(data.defeatedUnlocks),
    wikiPage,
  }));

  return {
    game: gameSlug,
    areas,
    levels,
    switchPalaces,
    items,
    bosses,
  };
}

export function loadKnowledge(gameSlug: string, root = "openwiki"): KnowledgeIndex {
  const gameDir = join(root, gameSlug);
  if (!existsSync(gameDir)) {
    throw new KnowledgeLoaderError(`${gameDir}: base de conhecimento do jogo ausente`);
  }
  try {
    const { pages } = readEntityPages(gameSlug, gameDir, root);
    return buildIndex(gameSlug, pages);
  } catch (error) {
    if (error instanceof KnowledgeLoaderError) throw error;
    throw new KnowledgeLoaderError(
      `${gameDir}: ${(error as Error).message}`,
    );
  }
}

export function discoverGameSlugs(root = "openwiki"): string[] {
  if (!existsSync(root)) {
    throw new KnowledgeLoaderError(`${root}: base de conhecimento ausente`);
  }
  return readdirSync(root)
    .filter((entry) => {
      if (entry.startsWith(".")) return false;
      const dir = join(root, entry);
      return (
        statSync(dir).isDirectory() && existsSync(join(dir, "schema.md"))
      );
    })
    .sort();
}

export function loadGameRegistry(root = "openwiki"): GameRegistry {
  const slugs = discoverGameSlugs(root);
  if (slugs.length === 0) {
    throw new KnowledgeLoaderError(`${root}: nenhum jogo com schema.md encontrado`);
  }
  const entries: Array<[string, KnowledgeIndex]> = slugs.map((slug) => {
    try {
      return [slug, loadKnowledge(slug, root)];
    } catch (error) {
      throw new KnowledgeLoaderError(
        `jogo "${slug}" inválido: ${(error as Error).message}`,
      );
    }
  });
  return new GameRegistry(entries);
}

export function validateWiki(root = "openwiki"): {
  games: string[];
  pages: number;
} {
  const slugs = discoverGameSlugs(root);
  const failures: string[] = [];
  let pages = 0;
  for (const slug of slugs) {
    const gameDir = join(root, slug);
    try {
      const { pages: entityPages } = readEntityPages(slug, gameDir, root);
      buildIndex(slug, entityPages);
      pages += entityPages.length;
    } catch (error) {
      failures.push((error as Error).message);
    }
  }
  if (slugs.length === 0) {
    failures.push(`${root}: nenhum jogo com schema.md encontrado`);
  }
  if (failures.length > 0) throw new WikiValidationError(failures);
  return { games: slugs, pages };
}
