// A definição de um jogo é o contrato entre a wiki (KnowledgeIndex), o
// ProfileConfig e as regras determinísticas de progressão. O motor único
// consome esta definição — nunca ramifica por slug de jogo.

import { type ProfileConfig } from "../profiler/profile-config.js";
import { type PlayerWorldState } from "../progression/progression-rules.js";
import {
  type KnowledgeArea,
  type KnowledgeIndex,
  type KnowledgeItem,
  type KnowledgeLevel,
} from "./knowledge-index.js";

export interface GatingHint {
  message: string;
  evidence: { wikiPage: string };
}

/** Estratégia de evidência do jogo: como cada entidade vira `evidence.wikiPage`. */
export interface EvidenceStrategy {
  area(area: KnowledgeArea): { wikiPage: string };
  level(level: KnowledgeLevel): { wikiPage: string };
  item(item: KnowledgeItem): { wikiPage: string };
}

export const defaultEvidenceStrategy: EvidenceStrategy = {
  area: (area) => ({ wikiPage: area.wikiPage }),
  level: (level) => ({ wikiPage: level.wikiPage }),
  item: (item) => ({ wikiPage: item.wikiPage }),
};

export interface GatingContext {
  index: KnowledgeIndex;
  state: PlayerWorldState;
  evidence: EvidenceStrategy;
}

export type GatingHandler = (context: GatingContext) => GatingHint | undefined;

export interface PreparationConfig {
  /** Contextos (boss/level/área) relevantes para `recommended-for` no gatilho atual. */
  contexts(index: KnowledgeIndex, state: PlayerWorldState): readonly string[];
  message(
    item: KnowledgeItem,
    index: KnowledgeIndex,
    state: PlayerWorldState,
  ): string;
}

export interface NextGoalConfig {
  message(goal: { area: KnowledgeArea; level: KnowledgeLevel }): string;
}

export interface ProgressionConfig {
  initialArea: string;
  ignoredAreas: readonly string[];
  gatingHandlers: readonly GatingHandler[];
  preparation?: PreparationConfig;
  nextGoal: NextGoalConfig;
  evidence: EvidenceStrategy;
}

export interface GameDefinition {
  game: string;
  index: KnowledgeIndex;
  profileConfig: ProfileConfig;
  progression: ProgressionConfig;
}
