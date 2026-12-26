import { existsSync, readdirSync, readFileSync } from "node:fs";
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

export class KnowledgeLoaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeLoaderError";
  }
}

const ENTITY_DIRS = [
  "areas",
  "levels",
  "power-ups",
  "items",
  "bosses",
  "switch-palaces",
] as const;

const REQUIRED_FIELDS: Record<string, readonly string[]> = {
  area: ["id", "name", "order", "unlocks"],
  level: ["id", "name", "area", "kind", "exits", "prerequisites", "rewards", "boss"],
  "switch-palace": ["id", "name", "unlocks"],
  "power-up": ["id", "name", "effect", "recommendedFor"],
  item: ["id", "name", "effect"],
  boss: ["id", "name", "castle", "defeatedUnlocks"],
};

const TYPE_BY_DIR: Record<string, string> = {
  areas: "area",
  levels: "level",
  "power-ups": "power-up",
  items: "item",
  bosses: "boss",
  "switch-palaces": "switch-palace",
};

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

export function loadKnowledge(gameSlug: string, root = "openwiki"): KnowledgeIndex {
  const gameDir = join(root, gameSlug);
  if (!existsSync(gameDir)) {
    throw new KnowledgeLoaderError(`${gameDir}: base de conhecimento do jogo ausente`);
  }

  const pages: EntityPage[] = [];

  for (const dir of ENTITY_DIRS) {
    const dirPath = join(gameDir, dir);
    if (!existsSync(dirPath)) continue;
    const files = readdirSync(dirPath).filter(
      (f) => f.endsWith(".md") && f !== "index.md",
    );
    const expectedType = TYPE_BY_DIR[dir];
    if (!expectedType) {
      throw new KnowledgeLoaderError(
        `${dirPath}: diretório de entidades desconhecido`,
      );
    }
    for (const file of files) {
      const path = join(dirPath, file);
      const text = readFileSync(path, "utf8");
      const data = schemaData(text, path);
      const type = data["type"];
      if (typeof type !== "string" || type !== expectedType) {
        throw new KnowledgeLoaderError(
          `${path}: "type" esperado "${expectedType}", recebido ${JSON.stringify(type)}`,
        );
      }
      requireFields(data, REQUIRED_FIELDS[expectedType] ?? [], path);
      pages.push({
        type: expectedType,
        data: normalizeObject(data),
        wikiPage: wikiPath(root, gameSlug, dir, file),
      });
    }
  }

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
