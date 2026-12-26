import { Inject, Injectable } from "@nestjs/common";
import {
  GAME_TOPIC,
  resolveGame,
  type GameEvent,
  type PlayerProfile,
} from "../../domain/events/game-events.js";
import { EventBusService } from "../event-bus/event-bus.service.js";
import {
  emptyWorldState,
  nextGoalArea,
  observeWorld,
  progressionRecommendation,
  type PlayerWorldState,
  type ProgressionRecommendation,
} from "../../domain/progression/progression-rules.js";
import {
  GAME_REGISTRY,
  GameRegistry,
} from "../../domain/knowledge/game-registry.js";
import { type GameDefinition } from "../../domain/knowledge/game-definition.js";

/**
 * Assina a telemetria e o perfil, resolve a `GameDefinition` no `GameRegistry`
 * (carregado no boot) e publica `game/recommendations` — no máximo 1
 * recomendação por gatilho, prioridade gating > preparo > objetivo.
 * Evento de jogo desconhecido é ignorado com log (falha fechada).
 */
@Injectable()
export class ProgressionAdvisorService {
  private readonly states = new Map<string, PlayerWorldState>();
  private readonly lastMessage = new Map<string, string>();

  constructor(
    @Inject(EventBusService) private readonly bus: EventBusService,
    @Inject(GAME_REGISTRY) private readonly games: GameRegistry,
  ) {
    this.bus.subscribe(GAME_TOPIC.areaEntered, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.levelStarted, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.levelCompleted, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.inventoryOpened, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.bossEngaged, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.itemAcquired, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.profileChanged, (e) => this.onProfile(e));
  }

  private stateOf(
    definition: GameDefinition,
    sessionId: string,
  ): PlayerWorldState {
    const key = `${definition.game}:${sessionId}`;
    let state = this.states.get(key);
    if (state === undefined) {
      state = emptyWorldState(
        sessionId,
        "casual",
        definition.game,
        definition.progression.initialArea,
      );
      this.states.set(key, state);
    }
    return state;
  }

  private onTelemetry(event: {
    game?: string;
    sessionId: string;
    ts: number;
    type: string;
    data: {
      area?: string;
      level?: string;
      exit?: string;
      boss?: string;
      reason?: string;
      item?: string;
    };
  }): void {
    const game = resolveGame(event);
    const definition = this.games.definition(game);
    if (definition === undefined) {
      console.warn(`[progression-advisor] jogo desconhecido "${game}" ignorado`);
      return;
    }
    const state = this.stateOf(definition, event.sessionId);
    const next = observeWorld(state, {
      type: event.type,
      ts: event.ts,
      data: event.data,
    });
    this.states.set(`${game}:${event.sessionId}`, next);
    this.publishIfNew(
      next,
      progressionRecommendation(definition, next),
      event.ts,
    );
  }

  private onProfile(event: {
    game?: string;
    sessionId: string;
    ts: number;
    data: { profile: PlayerProfile };
  }): void {
    const game = resolveGame(event);
    const definition = this.games.definition(game);
    if (definition === undefined) {
      console.warn(`[progression-advisor] jogo desconhecido "${game}" ignorado`);
      return;
    }
    const state = this.stateOf(definition, event.sessionId);
    const updated: PlayerWorldState = { ...state, profile: event.data.profile };
    this.states.set(`${game}:${event.sessionId}`, updated);
    this.publishIfNew(
      updated,
      progressionRecommendation(definition, updated),
      event.ts,
    );
  }

  private publishIfNew(
    state: PlayerWorldState,
    recommendation: ProgressionRecommendation | undefined,
    ts: number,
  ): void {
    if (recommendation === undefined) return;
    const key = `${state.game}:${state.sessionId}`;
    const dedupe = `${recommendation.profile}:${recommendation.message}`;
    if (this.lastMessage.get(key) === dedupe) return;
    this.lastMessage.set(key, dedupe);
    this.bus.publish({
      type: GAME_TOPIC.recommendations,
      game: state.game,
      sessionId: state.sessionId,
      ts,
      data: {
        source: recommendation.source,
        profile: recommendation.profile,
        message: recommendation.message,
        evidence: recommendation.evidence,
      },
    });
  }
}

export { nextGoalArea };
