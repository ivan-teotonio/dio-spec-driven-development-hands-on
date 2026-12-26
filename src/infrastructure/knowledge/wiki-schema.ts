import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export class WikiSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WikiSchemaError";
  }
}

function toCamel(key: string): string {
  return key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function parseFields(cell: string): string[] {
  return cell
    .split(",")
    .map((segment) => segment.match(/`([^`]+)`/)?.[1])
    .filter((field): field is string => field !== undefined && field.length > 0)
    .map(toCamel);
}

/**
 * Extrai o manifesto do jogo a partir de `schema.md`: a tabela de tipos de
 * página (`| \`type\` | \`campo\`, ... |`) vira `type → campos obrigatórios`.
 * O mesmo manifesto alimenta o carregador (boot) e a validação da wiki (CI).
 */
export function parseSchemaManifest(
  markdown: string,
  file = "schema.md",
): Record<string, readonly string[]> {
  const manifest: Record<string, readonly string[]> = {};
  for (const line of markdown.split(/\r?\n/)) {
    const row = line.match(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|\s*([^|]*)\|/);
    if (!row) continue;
    const type = row[1] as string;
    const fields = parseFields(row[2] as string);
    if (type === "type" || fields.length === 0) continue;
    manifest[type] = fields;
  }
  if (Object.keys(manifest).length === 0) {
    throw new WikiSchemaError(`${file}: manifesto de tipos ausente ou vazio`);
  }
  return manifest;
}

export function loadGameSchema(
  gameDir: string,
  slug: string,
): Record<string, readonly string[]> {
  const schemaFile = join(gameDir, "schema.md");
  if (!existsSync(schemaFile)) {
    throw new WikiSchemaError(
      `${gameDir}: schema.md ausente para o jogo "${slug}"`,
    );
  }
  return parseSchemaManifest(readFileSync(schemaFile, "utf8"), schemaFile);
}
