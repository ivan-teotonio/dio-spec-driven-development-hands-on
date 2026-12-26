from fakes import FakeAdviceModel, FakeEventBus, FakeWikiRetriever, profile_changed

from world_advisor.advisor import WorldAdvisor
from world_advisor.models import GameEvent, RecommendationDraft, resolve_game

PAGE = "openwiki/super-mario-world/levels/forest-of-illusion-4.md"
HK_PAGE = "openwiki/hollow-knight/items/lumafly-lantern.md"


def test_resolve_game_defaults_absent_or_empty_to_super_mario_world() -> None:
    assert (
        resolve_game(GameEvent(type="game/profile_changed", sessionId="s1", ts=1, data={}))
        == "super-mario-world"
    )
    assert (
        resolve_game(
            GameEvent(
                type="game/profile_changed", game="", sessionId="s1", ts=1, data={}
            )
        )
        == "super-mario-world"
    )
    assert (
        resolve_game(
            GameEvent(
                type="game/profile_changed",
                game="hollow-knight",
                sessionId="s1",
                ts=1,
                data={},
            )
        )
        == "hollow-knight"
    )


def test_profile_changed_publishes_world_advice_with_retrieved_evidence() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    model = FakeAdviceModel(
        RecommendationDraft(message="Use a Capa Feather para alcançar a saída.", wikiPage=PAGE)
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(profile_changed())

    assert len(bus.published) == 1
    published = bus.published[0]
    assert published.type == "game/recommendations"
    assert published.game == "super-mario-world"
    assert published.sessionId == "sessao-1"
    assert published.ts == 123
    assert published.data["source"] == "world-advisor"
    assert published.data["profile"] == "completionist"
    assert published.data["message"] == "Use a Capa Feather para alcançar a saída."
    assert published.data["evidence"]["wikiPage"] == PAGE
    assert retriever.games == ["super-mario-world"]
    assert retriever.queries == ["perfil completionist super-mario-world"]
    assert model.calls[0][2] == "super-mario-world"


def test_hollow_knight_event_publishes_with_game_and_scoped_evidence() -> None:
    retriever = FakeWikiRetriever({HK_PAGE: "# Lumafly Lantern\nIlumina passagens escuras."})
    model = FakeAdviceModel(
        RecommendationDraft(message="Obtenha a Lumafly Lantern.", wikiPage=HK_PAGE)
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(
        profile_changed(
            profile="casual", session_id="hk1", ts=456, game="hollow-knight"
        )
    )

    assert len(bus.published) == 1
    published = bus.published[0]
    assert published.game == "hollow-knight"
    assert published.data["evidence"]["wikiPage"] == HK_PAGE
    assert retriever.games == ["hollow-knight"]
    assert "hollow-knight" in retriever.queries[0]
    assert model.calls[0][2] == "hollow-knight"
    assert list(model.calls[0][1]) == [HK_PAGE]


def test_pages_outside_game_prefix_are_filtered_before_read() -> None:
    retriever = FakeWikiRetriever(
        {
            PAGE: "# Forest of Illusion 4\nSaída secreta no topo.",
            HK_PAGE: "# Lumafly Lantern\nIlumina passagens escuras.",
        }
    )
    # O modelo cita a página de SMW, que está fora do prefixo do HK.
    model = FakeAdviceModel(
        RecommendationDraft(message="Use a Capa Feather.", wikiPage=PAGE)
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(
        profile_changed(game="hollow-knight")
    )

    assert retriever.reads == [HK_PAGE]
    assert list(model.calls[0][1]) == [HK_PAGE]
    assert bus.published == []


def test_invented_wiki_page_is_not_published() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    model = FakeAdviceModel(
        RecommendationDraft(
            message="Pule o chefe pela direita.",
            wikiPage="openwiki/super-mario-world/levels/invented.md",
        )
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(profile_changed())

    assert bus.published == []


def test_unknown_game_without_pages_fails_closed_without_model_call() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    model = FakeAdviceModel(
        RecommendationDraft(message="Use a Capa Feather.", wikiPage=PAGE)
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(
        profile_changed(game="jogo-inexistente")
    )

    assert retriever.reads == []
    assert model.calls == []
    assert bus.published == []


def test_dedupe_is_keyed_by_game_session_and_profile() -> None:
    class PerGameModel:
        def __init__(self) -> None:
            self.calls: list[tuple[str, dict[str, str], str]] = []

        def generate(
            self, profile: str, pages: dict[str, str], game: str
        ) -> RecommendationDraft:
            self.calls.append((profile, pages, game))
            return RecommendationDraft(
                message=f"dica {game} para {profile}",
                wikiPage=next(iter(pages)),
            )

    retriever = FakeWikiRetriever(
        {
            PAGE: "# Forest of Illusion 4\nSaída secreta no topo.",
            HK_PAGE: "# Lumafly Lantern\nIlumina passagens escuras.",
        }
    )
    model = PerGameModel()
    bus = FakeEventBus()
    advisor = WorldAdvisor(retriever, model, bus)

    advisor.advise(profile_changed(profile="casual", ts=1))
    advisor.advise(profile_changed(profile="casual", ts=2))
    advisor.advise(profile_changed(profile="casual", ts=3, game="hollow-knight"))
    advisor.advise(
        profile_changed(profile="completionist", ts=4, game="hollow-knight")
    )

    assert [(event.game, event.data["profile"]) for event in bus.published] == [
        ("super-mario-world", "casual"),
        ("hollow-knight", "casual"),
        ("hollow-knight", "completionist"),
    ]
    assert len(model.calls) == 3


def test_telemetry_event_does_not_trigger_the_agent() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    model = FakeAdviceModel(
        RecommendationDraft(message="Use a Capa Feather para alcançar a saída.", wikiPage=PAGE)
    )
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(
        GameEvent(
            type="game/telemetry/level_completed",
            sessionId="sessao-1",
            ts=123,
            data={"levelId": "forest-of-illusion-4", "durationMs": 42000},
        )
    )

    assert bus.published == []
    assert model.calls == []


def test_transient_retrieval_failure_is_retried() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    retriever.fail_times = 1
    bus = FakeEventBus()

    WorldAdvisor(
        retriever,
        FakeAdviceModel(
            RecommendationDraft(message="Use a Capa Feather para alcançar a saída.", wikiPage=PAGE)
        ),
        bus,
    ).advise(profile_changed())

    assert len(bus.published) == 1


def test_permanent_retrieval_failure_does_not_publish() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    retriever.fail_times = 99
    bus = FakeEventBus()

    WorldAdvisor(
        retriever,
        FakeAdviceModel(
            RecommendationDraft(message="Use a Capa Feather para alcançar a saída.", wikiPage=PAGE)
        ),
        bus,
    ).advise(profile_changed())

    assert bus.published == []


def test_model_failure_does_not_publish() -> None:
    retriever = FakeWikiRetriever({PAGE: "# Forest of Illusion 4\nSaída secreta no topo."})
    model = FakeAdviceModel(
        RecommendationDraft(message="Use a Capa Feather para alcançar a saída.", wikiPage=PAGE)
    )
    model.fail_times = 99
    bus = FakeEventBus()

    WorldAdvisor(retriever, model, bus).advise(profile_changed())

    assert bus.published == []
