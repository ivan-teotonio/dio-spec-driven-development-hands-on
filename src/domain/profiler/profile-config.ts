import { type PlayerProfile } from "../events/game-events.js";

/**
 * Configuração de inferência de perfil por jogo. Os perfis em si são globais
 * (`casual`, `completionist`, `speedrunner`); cada jogo fornece seus sinais,
 * thresholds e tokens — o inferidor não ramifica por slug.
 */
export interface ProfileConfig {
  bootstrapEvents: number;
  speedMedianMs: number;
  /** Número de saídas não normais para classificar completionist; 0 desativa. */
  completionSecrets: number;
  /** Número de áreas/itens opcionais para classificar completionist; 0 desativa. */
  completionOptional: number;
  completionCollects: number;
  optionalLevelIds: readonly string[];
  optionalAreaIds: readonly string[];
  optionalItemIds: readonly string[];
  collectFromItemAcquired: boolean;
  collectFromInventoryOpened: boolean;
  nonNormalExitsAsDeviation: boolean;
  signals: Record<PlayerProfile, readonly string[]>;
}

const SMW_SIGNALS: Record<PlayerProfile, readonly string[]> = {
  speedrunner: ["mediana-rapida", "sem-segredos"],
  completionist: ["segredos", "coletas"],
  casual: ["sem-segredos", "sem-pressa"],
};

const HK_SIGNALS: Record<PlayerProfile, readonly string[]> = {
  speedrunner: ["mediana-rapida", "sem-opcionais"],
  completionist: ["opcionais", "coletas"],
  casual: ["sem-opcionais", "sem-pressa"],
};

export const SMW_PROFILE_CONFIG: ProfileConfig = {
  bootstrapEvents: 5,
  speedMedianMs: 60_000,
  completionSecrets: 2,
  completionOptional: 0,
  completionCollects: 4,
  optionalLevelIds: [],
  optionalAreaIds: [],
  optionalItemIds: [],
  collectFromItemAcquired: false,
  collectFromInventoryOpened: true,
  nonNormalExitsAsDeviation: true,
  signals: SMW_SIGNALS,
};

export const HK_PROFILE_CONFIG: ProfileConfig = {
  bootstrapEvents: 5,
  speedMedianMs: 180_000,
  completionSecrets: 0,
  completionOptional: 2,
  completionCollects: 4,
  optionalLevelIds: ["ancestral-mound", "lake-of-unn"],
  optionalAreaIds: [],
  optionalItemIds: ["mantis-claw", "desolate-dive"],
  collectFromItemAcquired: true,
  collectFromInventoryOpened: true,
  nonNormalExitsAsDeviation: true,
  signals: HK_SIGNALS,
};

export const PROFILE_CONFIGS: Readonly<Record<string, ProfileConfig>> = {
  "super-mario-world": SMW_PROFILE_CONFIG,
  "hollow-knight": HK_PROFILE_CONFIG,
};

export function profileConfigForGame(
  game: string,
): ProfileConfig | undefined {
  return PROFILE_CONFIGS[game];
}
