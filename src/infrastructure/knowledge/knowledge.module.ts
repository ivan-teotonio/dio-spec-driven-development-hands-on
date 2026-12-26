import { Module } from "@nestjs/common";
import { GAME_REGISTRY } from "../../domain/knowledge/game-registry.js";
import { loadGameRegistry } from "./knowledge-loader.js";

/**
 * Carrega, no boot, todos os jogos descobertos em `openwiki/<game>/` com
 * `schema.md`. Qualquer jogo inválido derruba o boot (fail fast).
 */
@Module({
  providers: [
    { provide: GAME_REGISTRY, useFactory: () => loadGameRegistry() },
  ],
  exports: [GAME_REGISTRY],
})
export class KnowledgeModule {}
