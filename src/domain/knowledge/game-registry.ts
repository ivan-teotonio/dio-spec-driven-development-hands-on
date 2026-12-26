import { type KnowledgeIndex } from "./knowledge-index.js";

// O contrato de DI do registro de jogos (infrastructure fornece, application consulta).
export const GAME_REGISTRY = Symbol("GameRegistry");

/**
 * Registro de jogos carregados no boot: slug do título → índice canônico.
 * Descoberto automaticamente a partir de `openwiki/<game-slug>/schema.md`.
 */
export class GameRegistry {
  private readonly indexes: Map<string, KnowledgeIndex>;

  constructor(entries: Iterable<[string, KnowledgeIndex]>) {
    this.indexes = new Map(entries);
  }

  get(slug: string): KnowledgeIndex | undefined {
    return this.indexes.get(slug);
  }

  has(slug: string): boolean {
    return this.indexes.has(slug);
  }

  slugs(): string[] {
    return [...this.indexes.keys()];
  }

  entries(): Array<[string, KnowledgeIndex]> {
    return [...this.indexes.entries()];
  }
}
