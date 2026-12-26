import { Inject, Injectable } from "@nestjs/common";
import {
  GAME_TOPIC,
  resolveGame,
  type GameEvent,
  type PlayerProfile,
} from "../../domain/events/game-events.js";
import { EventBusService } from "../event-bus/event-bus.service.js";
import {
  GAME_REGISTRY,
  GameRegistry,
} from "../../domain/knowledge/game-registry.js";
import {
  inferProfile,
  observe,
  type ProfileResult,
} from "../../domain/profiler/infer-profile.js";
import { profileConfigForGame } from "../../domain/profiler/profile-config.js";

interface ProfileSnapshot {
  profile: PlayerProfile;
  confidence: number;
  signals: string[];
}

/**
 * Assina a telemetria no construtor, agrega os sinais da sessão e publica
 * `game/profile_changed` — na primeira inferência (após o bootstrap) e em
 * mudanças. As regras de inferência são puras (`domain/profiler`).
 */
@Injectable()
export class PlayerProfilerService {
  private readonly sessions = new Map<string, GameEvent[]>();
  private readonly inferred = new Map<string, ProfileSnapshot>();

  constructor(
    @Inject(EventBusService) private readonly bus: EventBusService,
    @Inject(GAME_REGISTRY) private readonly games: GameRegistry,
  ) {
    this.subscribeTelemetry();
  }

  private subscribeTelemetry(): void {
    this.bus.subscribe(GAME_TOPIC.areaEntered, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.levelStarted, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.levelCompleted, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.inventoryOpened, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.bossEngaged, (e) => this.onTelemetry(e));
    this.bus.subscribe(GAME_TOPIC.itemAcquired, (e) => this.onTelemetry(e));
  }

  private onTelemetry(event: GameEvent): void {
    const game = resolveGame(event);
    const config = profileConfigForGame(game);
    if (!this.games.has(game) || config === undefined) {
      console.warn(`[player-profiler] jogo desconhecido "${game}" ignorado`);
      return;
    }
    const key = `${game}:${event.sessionId}`;
    const state = this.sessions.get(key) ?? [];
    const next = observe(state, event);
    this.sessions.set(key, next);

    const result: ProfileResult | undefined = inferProfile(next, config);
    if (!result) return;

    const previous = this.inferred.get(key);
    if (previous?.profile === result.profile) return;

    const snapshot: ProfileSnapshot = {
      profile: result.profile,
      confidence: result.confidence,
      signals: result.signals,
    };
    this.inferred.set(key, snapshot);
    this.bus.publish({
      type: GAME_TOPIC.profileChanged,
      game,
      sessionId: event.sessionId,
      ts: event.ts,
      data: snapshot,
    });
  }
}
