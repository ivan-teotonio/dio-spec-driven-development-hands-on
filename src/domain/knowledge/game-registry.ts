import { gameDefinitionFor } from "./game-catalog.js";
import {
  type GameDefinition,
} from "./game-definition.js";
import { type KnowledgeIndex } from "./knowledge-index.js";

// O contrato de DI do registro de jogos (infrastructure fornece, application consulta).
export const GAME_REGISTRY = Symbol("GameRegistry");

type GameRegistryEntry = GameDefinition | KnowledgeIndex;

function isGameDefinition(entry: GameRegistryEntry): entry is GameDefinition {
  return "index" in entry && "progression" in entry;
}

/**
 * Registro de jogos carregados no boot: slug do título → GameDefinition
 * (índice canônico + ProfileConfig + regras de progressão + evidência).
 * Descoberto automaticamente a partir de `openwiki/<game-slug>/schema.md`.
 */
export class GameRegistry {
  private readonly definitions: Map<string, GameDefinition>;

  constructor(entries: Iterable<[string, GameRegistryEntry]>) {
    this.definitions = new Map();
    for (const [slug, entry] of entries) {
      this.definitions.set(
        slug,
        isGameDefinition(entry) ? entry : gameDefinitionFor(slug, entry),
      );
    }
  }

  get(slug: string): KnowledgeIndex | undefined {
    return this.definitions.get(slug)?.index;
  }

  definition(slug: string): GameDefinition | undefined {
    return this.definitions.get(slug);
  }

  has(slug: string): boolean {
    return this.definitions.has(slug);
  }

  slugs(): string[] {
    return [...this.definitions.keys()];
  }

  entries(): Array<[string, KnowledgeIndex]> {
    return [...this.definitions.entries()].map(([slug, definition]) => [
      slug,
      definition.index,
    ]);
  }

  all(): Array<[string, GameDefinition]> {
    return [...this.definitions.entries()];
  }
}
