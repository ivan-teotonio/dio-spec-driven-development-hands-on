// Catálogo das definições de jogo: liga cada slug conhecido ao seu
// ProfileConfig e às suas regras de progressão. O motor não conhece estes
// slugs — apenas consome a GameDefinition resultante.

import {
  HK_PROFILE_CONFIG,
  SMW_PROFILE_CONFIG,
} from "../profiler/profile-config.js";
import {
  defaultEvidenceStrategy,
  type GameDefinition,
  type GatingHandler,
  type PreparationConfig,
} from "./game-definition.js";
import { type KnowledgeIndex } from "./knowledge-index.js";

function bossPreparationMessage(
  item: { name: string; effect: string },
  bossLevelName: string,
): string {
  return `Boss em ${bossLevelName}: leve o ${item.name} — ${item.effect}.`;
}

const smwLoopGating: GatingHandler = ({ index, state, evidence }) => {
  // O gating de SMW: nível cuja saída normal aponta para si mesmo (o loop da
  // Forest of Illusion) — o progresso exige o secret exit daquele nível.
  const looped = state.completedLevels.find((levelId) => {
    const level = index.levels.find((candidate) => candidate.id === levelId);
    const normal = level?.exits.find((exit) => exit.kind === "normal");
    return normal !== undefined && normal.goesTo === levelId;
  });
  if (looped === undefined) return undefined;
  const level = index.levels.find((candidate) => candidate.id === looped);
  const secret = level?.exits.find((exit) => exit.kind === "secret");
  if (level === undefined || secret === undefined) return undefined;
  return {
    message: `A saída normal de ${looped} não progride — o caminho é a saída secreta, que leva a ${secret.goesTo}.`,
    evidence: evidence.level(level),
  };
};

const hollowKnightAreaGating: GatingHandler = ({ index, state, evidence }) => {
  // O gating do HK: área atual com `prerequisites` de itens ainda não adquiridos.
  const area = index.areas.find((candidate) => candidate.id === state.currentArea);
  if (area === undefined) return undefined;
  for (const prerequisite of area.prerequisites) {
    if (state.itemsAcquired.includes(prerequisite)) continue;
    const item = index.items.find((candidate) => candidate.id === prerequisite);
    if (item === undefined) continue;
    return {
      message: `Para entrar em ${area.name}, você precisa de ${item.name} — ${item.effect}.`,
      evidence: evidence.item(item),
    };
  }
  return undefined;
};

const smwPreparation: PreparationConfig = {
  contexts: (index, state) => {
    if (state.bossEngaged === undefined) return [];
    const level = index.levels.find(
      (candidate) => candidate.id === state.bossEngaged?.level,
    );
    return level === undefined ? [] : ["castelos"];
  },
  message: (item, index, state) => {
    const level = index.levels.find(
      (candidate) => candidate.id === state.bossEngaged?.level,
    );
    return bossPreparationMessage(
      item,
      level?.name ?? state.bossEngaged?.level ?? "",
    );
  },
};

const hollowKnightPreparation: PreparationConfig = {
  contexts: (index, state) => {
    if (state.bossEngaged === undefined) return [];
    const level = index.levels.find(
      (candidate) => candidate.id === state.bossEngaged?.level,
    );
    const contexts = new Set<string>([
      state.bossEngaged.boss,
      state.bossEngaged.level,
    ]);
    if (level?.area !== undefined) contexts.add(level.area);
    return [...contexts].filter((context) => context.length > 0);
  },
  message: (item, index, state) => {
    const level = index.levels.find(
      (candidate) => candidate.id === state.bossEngaged?.level,
    );
    return bossPreparationMessage(
      item,
      level?.name ?? state.bossEngaged?.level ?? "",
    );
  },
};

function superMarioWorldDefinition(index: KnowledgeIndex): GameDefinition {
  return {
    game: "super-mario-world",
    index,
    profileConfig: SMW_PROFILE_CONFIG,
    progression: {
      initialArea: "yoshis-island",
      ignoredAreas: ["star-road"],
      gatingHandlers: [smwLoopGating],
      preparation: smwPreparation,
      nextGoal: {
        message: ({ area, level }) =>
          `Próximo objetivo: progredir na área ${area.id} até o castelo ${level.name}.`,
      },
      evidence: defaultEvidenceStrategy,
    },
  };
}

function hollowKnightDefinition(index: KnowledgeIndex): GameDefinition {
  return {
    game: "hollow-knight",
    index,
    profileConfig: HK_PROFILE_CONFIG,
    progression: {
      initialArea: "forgotten-crossroads",
      ignoredAreas: [],
      gatingHandlers: [hollowKnightAreaGating],
      preparation: hollowKnightPreparation,
      nextGoal: {
        message: ({ area, level }) =>
          `Próximo objetivo: progredir na área ${area.name} até ${level.name}.`,
      },
      evidence: defaultEvidenceStrategy,
    },
  };
}

function genericDefinition(
  slug: string,
  index: KnowledgeIndex,
): GameDefinition {
  const firstArea = [...index.areas].sort((a, b) => a.order - b.order)[0];
  return {
    game: slug,
    index,
    profileConfig: SMW_PROFILE_CONFIG,
    progression: {
      initialArea: firstArea?.id ?? "",
      ignoredAreas: [],
      gatingHandlers: [],
      nextGoal: {
        message: ({ area, level }) =>
          `Próximo objetivo: progredir na área ${area.name} até ${level.name}.`,
      },
      evidence: defaultEvidenceStrategy,
    },
  };
}

const BUILDERS: Record<
  string,
  (slug: string, index: KnowledgeIndex) => GameDefinition
> = {
  "super-mario-world": (_slug, index) => superMarioWorldDefinition(index),
  "hollow-knight": (_slug, index) => hollowKnightDefinition(index),
};

/** Resolve a definição do jogo; jogos sem definição própria recebem o fallback genérico. */
export function gameDefinitionFor(
  slug: string,
  index: KnowledgeIndex,
): GameDefinition {
  const builder = BUILDERS[slug];
  return builder !== undefined
    ? builder(slug, index)
    : genericDefinition(slug, index);
}
