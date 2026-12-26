// As regras puras de inferência de perfil — sem Nest, testáveis sem framework.
// A linguagem do domínio: perfis globais casual, completionist e speedrunner,
// parametrizados por `ProfileConfig` do jogo.

import {
  GAME_TOPIC,
  type GameEvent,
  type PlayerProfile,
} from "../events/game-events.js";
import {
  SMW_PROFILE_CONFIG,
  type ProfileConfig,
} from "./profile-config.js";

export const BOOTSTRAP_EVENTS = SMW_PROFILE_CONFIG.bootstrapEvents;

export interface ProfileResult {
  profile: PlayerProfile;
  confidence: number;
  signals: string[];
}

type LevelCompletedEvent = Extract<
  GameEvent,
  { type: typeof GAME_TOPIC.levelCompleted }
>;
type InventoryOpenedEvent = Extract<
  GameEvent,
  { type: typeof GAME_TOPIC.inventoryOpened }
>;
type ItemAcquiredEvent = Extract<
  GameEvent,
  { type: typeof GAME_TOPIC.itemAcquired }
>;

export function observe(
  state: readonly GameEvent[],
  event: GameEvent,
): GameEvent[] {
  return [...state, event];
}

function medianOf(values: number[]): number {
  if (values.length === 0) return Number.POSITIVE_INFINITY;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export interface ProfilerSignals {
  medianFast: boolean;
  noSecrets: boolean;
  plentySecrets: boolean;
  plentyCollects: boolean;
  /** Total de coletas (item_acquired e/ou inventory_opened conforme config). */
  collects: number;
  /** Saídas não normais observadas. */
  nonNormalExits: number;
  /** Quantidade de tokens opcionais distintos (levels/áreas/itens). */
  optionalCount: number;
  noOptional: boolean;
  plentyOptional: boolean;
}

function optionalTokens(
  state: readonly GameEvent[],
  config: ProfileConfig,
): Set<string> {
  const tokens = new Set<string>();
  const optionalLevels = new Set(config.optionalLevelIds);
  const optionalAreas = new Set(config.optionalAreaIds);
  const optionalItems = new Set(config.optionalItemIds);

  for (const event of state) {
    if (event.type === GAME_TOPIC.levelCompleted) {
      const level = (event as LevelCompletedEvent).data.level;
      if (optionalLevels.has(level)) tokens.add(`level:${level}`);
    } else if (event.type === GAME_TOPIC.areaEntered) {
      const area = (event as Extract<GameEvent, { type: typeof GAME_TOPIC.areaEntered }>).data.area;
      if (optionalAreas.has(area)) tokens.add(`area:${area}`);
    } else if (event.type === GAME_TOPIC.itemAcquired) {
      const item = (event as ItemAcquiredEvent).data.item;
      if (optionalItems.has(item)) tokens.add(`item:${item}`);
    }
  }
  return tokens;
}

export function collectSignals(
  state: readonly GameEvent[],
  config: ProfileConfig = SMW_PROFILE_CONFIG,
): ProfilerSignals {
  const completions = state.filter(
    (e): e is LevelCompletedEvent => e.type === GAME_TOPIC.levelCompleted,
  );
  const durations = completions.map((e) => e.data.durationMs);
  const nonNormalExits = config.nonNormalExitsAsDeviation
    ? completions.filter((e) => e.data.exit !== "normal").length
    : 0;

  let collects = 0;
  if (config.collectFromInventoryOpened) {
    collects += state.filter(
      (e): e is InventoryOpenedEvent =>
        e.type === GAME_TOPIC.inventoryOpened && e.data.reason === "collect",
    ).length;
  }
  if (config.collectFromItemAcquired) {
    collects += state.filter(
      (e): e is ItemAcquiredEvent => e.type === GAME_TOPIC.itemAcquired,
    ).length;
  }

  const optionalCount = optionalTokens(state, config).size;
  return {
    medianFast:
      durations.length > 0 &&
      medianOf(durations) < config.speedMedianMs,
    noSecrets: nonNormalExits === 0,
    plentySecrets:
      config.completionSecrets > 0 &&
      nonNormalExits >= config.completionSecrets,
    plentyCollects: collects >= config.completionCollects,
    collects,
    nonNormalExits,
    optionalCount,
    noOptional: optionalCount === 0,
    plentyOptional:
      config.completionOptional > 0 &&
      optionalCount >= config.completionOptional,
  };
}

export function inferProfile(
  state: readonly GameEvent[],
  config: ProfileConfig = SMW_PROFILE_CONFIG,
): ProfileResult | undefined {
  if (state.length < config.bootstrapEvents) return undefined;
  const signals = collectSignals(state, config);

  if (signals.medianFast && signals.noSecrets && signals.noOptional) {
    return {
      profile: "speedrunner",
      confidence: 1,
      signals: [...config.signals.speedrunner],
    };
  }
  const completionSignals = [
    signals.plentySecrets,
    signals.plentyOptional,
    signals.plentyCollects,
  ].filter(Boolean).length;
  if (completionSignals > 0) {
    return {
      profile: "completionist",
      confidence: completionSignals >= 2 ? 1 : 0.5,
      signals: [...config.signals.completionist],
    };
  }
  return {
    profile: "casual",
    confidence: 1,
    signals: [...config.signals.casual],
  };
}
