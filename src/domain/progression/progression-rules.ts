// As regras puras de progressão — sem Nest, testáveis sem framework.
// O motor é genérico sobre a `GameDefinition`: prioridade gating > preparo
// para boss > próximo objetivo, no máximo 1 recomendação por gatilho.

import {
  DEFAULT_GAME,
  type PlayerProfile,
} from "../events/game-events.js";
import {
  type GameDefinition,
  type GatingHint,
} from "../knowledge/game-definition.js";
import {
  type KnowledgeIndex,
  type KnowledgeLevel,
} from "../knowledge/knowledge-index.js";

export type AdvisorSource = "progression-advisor";

export interface PlayerWorldState {
  game: string;
  sessionId: string;
  profile: PlayerProfile;
  completedLevels: string[];
  secretExitsTaken: string[];
  bossesDefeated: string[];
  itemsAcquired: string[];
  currentArea: string;
  bossEngaged?: { boss: string; level: string };
}

export function emptyWorldState(
  sessionId: string,
  profile: PlayerProfile,
  game = DEFAULT_GAME,
  initialArea = "",
): PlayerWorldState {
  return {
    game,
    sessionId,
    profile,
    completedLevels: [],
    secretExitsTaken: [],
    bossesDefeated: [],
    itemsAcquired: [],
    currentArea: initialArea,
  };
}

export interface ProgressionRecommendation {
  source: AdvisorSource;
  profile: PlayerProfile;
  message: string;
  evidence: { wikiPage: string };
}

/** O estado de progresso da sessão, agregado da telemetria. */
export function observeWorld(
  state: PlayerWorldState,
  event: {
    type: string;
    ts: number;
    data: {
      area?: string;
      level?: string;
      exit?: string;
      durationMs?: number;
      boss?: string;
      reason?: string;
      item?: string;
    };
  },
): PlayerWorldState {
  const next: PlayerWorldState = { ...state };
  if (event.type === "game/telemetry/area_entered" && event.data.area) {
    next.currentArea = event.data.area;
  }
  if (event.type === "game/telemetry/level_completed" && event.data.level) {
    const level = event.data.level;
    next.completedLevels = state.completedLevels.includes(level)
      ? state.completedLevels
      : [...state.completedLevels, level];
    if (event.data.exit !== undefined && event.data.exit !== "normal") {
      next.secretExitsTaken = state.secretExitsTaken.includes(level)
        ? state.secretExitsTaken
        : [...state.secretExitsTaken, level];
    }
    if (state.bossEngaged?.level === level) {
      delete next.bossEngaged;
    }
  }
  if (event.type === "game/telemetry/boss_engaged" && event.data.boss) {
    next.bossEngaged = {
      boss: event.data.boss,
      level: event.data.level ?? "",
    };
  }
  if (event.type === "game/telemetry/item_acquired" && event.data.item) {
    const item = event.data.item;
    next.itemsAcquired = state.itemsAcquired.includes(item)
      ? state.itemsAcquired
      : [...state.itemsAcquired, item];
  }
  return next;
}

/** A primeira área (pela ordem, pulando as ignoradas) sem o boss principal derrotado. */
export function nextGoalArea(
  index: KnowledgeIndex,
  state: PlayerWorldState,
  ignoredAreas: readonly string[] = [],
): { area: string; level: KnowledgeLevel } | undefined {
  const order = [...index.areas].sort((a, b) => a.order - b.order);
  for (const area of order) {
    if (ignoredAreas.includes(area.id)) continue;
    const bossLevel = index.levels.find(
      (level) =>
        level.area === area.id && level.boss && level.kind === "main",
    );
    if (!bossLevel) continue;
    if (
      state.bossesDefeated.includes(bossLevel.id) ||
      state.completedLevels.includes(bossLevel.id)
    ) {
      continue;
    }
    return { area: area.id, level: bossLevel };
  }
  return undefined;
}

function recommend(
  state: PlayerWorldState,
  hint: GatingHint,
): ProgressionRecommendation {
  return {
    source: "progression-advisor",
    profile: state.profile,
    message: hint.message,
    evidence: hint.evidence,
  };
}

export function progressionRecommendation(
  definition: GameDefinition,
  state: PlayerWorldState,
): ProgressionRecommendation | undefined {
  const { index, progression } = definition;

  // 1. Gating: primeiro handler configurado que encontrar um bloqueio.
  const gatingContext = { index, state, evidence: progression.evidence };
  for (const handler of progression.gatingHandlers) {
    const hint = handler(gatingContext);
    if (hint !== undefined) return recommend(state, hint);
  }

  // 2. Preparo para boss: item recomendado para o contexto ainda não adquirido.
  if (state.bossEngaged !== undefined && progression.preparation !== undefined) {
    const preparation = progression.preparation;
    const contexts = preparation.contexts(index, state);
    if (contexts.length > 0) {
      const item = index.items.find(
        (candidate) =>
          !state.itemsAcquired.includes(candidate.id) &&
          candidate.recommendedFor.some((context) =>
            contexts.includes(context),
          ),
      );
      if (item !== undefined) {
        return recommend(state, {
          message: preparation.message(item, index, state),
          evidence: progression.evidence.item(item),
        });
      }
    }
  }

  // 3. Próximo objetivo: primeira área cujo boss principal não foi derrotado.
  const goal = nextGoalArea(index, state, progression.ignoredAreas);
  if (goal !== undefined) {
    const area = index.areas.find((candidate) => candidate.id === goal.area);
    if (area !== undefined) {
      return recommend(state, {
        message: progression.nextGoal.message({ area, level: goal.level }),
        evidence: progression.evidence.area(area),
      });
    }
  }
  return undefined;
}

export function levelWithSecret(index: KnowledgeIndex, id: string) {
  return index.levels.find((level) => level.id === id);
}
