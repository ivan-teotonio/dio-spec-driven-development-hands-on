"""Formato do contrato `game/#` espelhado em camelCase, como no código TypeScript."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

RECOMMENDATIONS_TOPIC = "game/recommendations"
DEFAULT_GAME = "super-mario-world"


@dataclass(frozen=True)
class GameEvent:
    type: str
    sessionId: str
    ts: int
    data: dict[str, Any]
    game: str | None = None


def resolve_game(event: GameEvent) -> str:
    """Slug do jogo do envelope; ausente/vazio equivale a `super-mario-world`."""
    if isinstance(event.game, str) and event.game:
        return event.game
    return DEFAULT_GAME


@dataclass(frozen=True)
class Evidence:
    wikiPage: str
    events: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class RecommendationDraft:
    message: str
    wikiPage: str


@dataclass(frozen=True)
class RecommendationData:
    source: str
    profile: str
    message: str
    evidence: Evidence


def recommendation_event(event: GameEvent, data: RecommendationData) -> GameEvent:
    return GameEvent(
        type=RECOMMENDATIONS_TOPIC,
        game=resolve_game(event),
        sessionId=event.sessionId,
        ts=event.ts,
        data=asdict(data),
    )
