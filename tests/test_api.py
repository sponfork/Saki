"""API tests. The LLM is replaced by a fake, so these never call Groq."""
import pytest
from fastapi.testclient import TestClient

from backend.api.routes import get_explainer
from backend.main import app


class FakeExplainer:
    def __init__(self):
        self.messages = None

    def complete(self, messages):
        self.messages = messages
        return "Ban Masha, we can't let her through."


@pytest.fixture
def client():
    from backend.api import routes
    app.dependency_overrides.clear()
    routes._EXPLAIN_CACHE.clear()  # each test starts with an empty answer cache
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_health(client):
    assert client.get("/api/health").json()["ok"] is True


def test_heroes(client):
    heroes = client.get("/api/heroes").json()
    assert len(heroes) >= 133
    assert {"slug", "name", "roles", "lanes"} <= set(heroes[0])


def test_hero_profile(client):
    body = client.get("/api/heroes/aamon").json()
    assert body["name"] == "Aamon" and body["title"]
    assert body["countered_by"] and body["strong_against"]
    assert all(d["games"] >= 2 for d in body["duos"])
    assert client.get("/api/heroes/not-a-hero").status_code == 404


def test_formats(client):
    formats = {f["id"]: f for f in client.get("/api/formats").json()}
    assert {"mpl", "ranked"} <= set(formats)
    assert len(formats["mpl"]["steps"]) == 20
    assert {fid: f["short"] for fid, f in formats.items()} == {
        "mpl": "TOURNAMENT", "ranked": "RANKED", "ranked_stack": "5-STACK"}
    assert [fid for fid, f in formats.items() if f["test"]] == ["ranked_stack"]


def test_suggest_first_step(client):
    r = client.post("/api/draft/suggest", json={"format": "mpl", "choices": [], "n": 3})
    body = r.json()
    assert r.status_code == 200
    assert body["step"] == {"index": 0, "side": "blue", "action": "ban", "simultaneous": False}
    assert len(body["suggestions"]) == 3
    top = body["suggestions"][0]
    assert top["score"] == pytest.approx(sum(top["factors"].values()), abs=0.01)


def test_stack_uses_season_games(client):
    source = lambda fmt: [e["source"] for e in client.post("/api/draft/suggest", json={"format": fmt}).json()  # noqa: E731
                          ["suggestions"][0]["evidence"] if e["type"] == "meta"]
    assert (source("mpl"), source("ranked_stack")) == (["MPL"], ["S43 pro"])
    assert client.post("/api/draft/suggest", json={"format": "nope"}).status_code == 422


def test_suggest_by_lane(client):
    heroes = {h["slug"]: h for h in client.get("/api/heroes").json()}
    r = client.post("/api/draft/suggest", json={"choices": [], "n": 10, "lane": "Jungle"})
    assert r.status_code == 200
    assert all("Jungle" in heroes[s["slug"]]["lanes"] for s in r.json()["suggestions"])
    assert client.post("/api/draft/suggest", json={"lane": None}).status_code == 200  # null = any lane
    assert client.post("/api/draft/suggest", json={"lane": "Top"}).status_code == 422


def test_suggest_includes_matchup(client):
    empty = client.post("/api/draft/suggest", json={"choices": []}).json()["matchup"]
    assert empty["verdict"] is None
    picks = ["skip"] * 6 + ["tigreal", "x-borg", "joy", "ling"]  # MPL: bp rp rp bp
    m = client.post("/api/draft/suggest", json={"format": "mpl", "choices": picks}).json()["matchup"]
    assert m["verdict"] in ("blue", "red", "even")
    assert m["margin"] == pytest.approx(m["blue"]["score"] - m["red"]["score"], abs=0.01)
    assert any(t["type"] == "key_matchup" for t in m["blue"]["plan"])  # Ling counters X.Borg


def test_suggest_rejects_illegal_draft(client):
    r = client.post("/api/draft/suggest", json={"format": "mpl", "choices": ["masha", "masha"]})
    assert r.status_code == 422
    assert "already" in r.json()["detail"]
    assert client.post("/api/draft/suggest", json={"format": "nope"}).status_code == 422
    assert client.post("/api/draft/suggest", json={"choices": ["not-a-hero"]}).status_code == 422


def test_suggest_after_skipped_bans(client):
    body = client.post("/api/draft/suggest", json={"format": "ranked", "choices": ["skip"] * 10, "n": 3}).json()
    assert body["step"] == {"index": 10, "side": "blue", "action": "pick", "simultaneous": False}
    assert len(body["suggestions"]) == 3


def test_suggest_complete_draft(client):
    choices = []
    while True:
        body = client.post("/api/draft/suggest", json={"format": "ranked", "choices": choices, "n": 1}).json()
        if body["done"]:
            break
        choices.append(body["suggestions"][0]["slug"])
    assert len(choices) == 20 and body["suggestions"] == [] and body["step"] is None


def test_explain_without_key_is_503(client):
    app.dependency_overrides[get_explainer] = lambda: None
    r = client.post("/api/draft/explain", json={"format": "mpl", "choices": []})
    assert r.status_code == 503


def test_explain_uses_engine_facts(client):
    fake = FakeExplainer()
    app.dependency_overrides[get_explainer] = lambda: fake
    r = client.post("/api/draft/explain", json={"format": "mpl", "choices": []})
    assert r.status_code == 200
    body = r.json()
    assert body["explanation"] == "Ban Masha, we can't let her through."
    fact_sheet = fake.messages[1]["content"]
    # Every suggested hero, with its score, is in the fact sheet the LLM saw.
    for s in body["suggestions"]:
        assert f"{s['name']} (score {s['score']})" in fact_sheet


def test_explain_hides_enemy_bans_during_blind_ranked_bans(client):
    fake = FakeExplainer()
    app.dependency_overrides[get_explainer] = lambda: fake
    # Ranked: blue's 5 bans, then red's first (blind) ban.
    choices = ["masha", "marcel", "argus", "aulus", "rafaela"]
    r = client.post("/api/draft/explain", json={"format": "ranked", "choices": choices})
    assert r.status_code == 200
    assert "Enemy bans" not in fake.messages[1]["content"]


def test_explain_llm_failure_is_502(client):
    class Broken:
        def complete(self, messages):
            raise RuntimeError("network down")
    app.dependency_overrides[get_explainer] = lambda: Broken()
    assert client.post("/api/draft/explain", json={}).status_code == 502


def test_number_guard_retries_once(client):
    class MakesUpNumbers:
        def __init__(self):
            self.calls = []

        def complete(self, messages):
            self.calls.append(messages)
            return "Pick it, +9.9pp edge!" if len(self.calls) == 1 else "Pick it."
    llm = MakesUpNumbers()
    app.dependency_overrides[get_explainer] = lambda: llm
    body = client.post("/api/draft/explain", json={}).json()
    assert body["explanation"] == "Pick it."
    assert len(llm.calls) == 2 and "9.9" in llm.calls[1][-1]["content"]


def test_unknown_numbers():
    from backend.llm.saki import unknown_numbers
    sheet = "Alice (score 4.75): counters Aulus (+2.7pp); ranked win rate 50.2%"
    assert unknown_numbers("Alice gives +2.7pp and 50.2%, top 2 picks", sheet) == []
    assert unknown_numbers("Alice gives +3.1pp", sheet) == ["3.1"]


def test_serves_built_frontend(client):
    from backend.main import FRONTEND_DIST
    if not FRONTEND_DIST.is_dir():
        pytest.skip("frontend not built (run npm run build in frontend/)")
    r = client.get("/")
    assert r.status_code == 200 and '<div id="root">' in r.text
    assert client.get("/api/health").json()["ok"] is True  # API still wins over the static mount


def test_explain_is_cached_per_position(client):
    fake = FakeExplainer()
    calls = []
    fake.complete = lambda m: calls.append(m) or "Cached answer."
    app.dependency_overrides[get_explainer] = lambda: fake
    for _ in range(3):
        assert client.post("/api/draft/explain", json={"choices": ["masha"]}).json()["explanation"] == "Cached answer."
    assert len(calls) == 1
    client.post("/api/draft/explain", json={"choices": ["masha", "freya"]})
    assert len(calls) == 2  # a new position asks again
    client.post("/api/draft/explain", json={"choices": ["masha", "freya"], "lane": "Gold"})
    assert len(calls) == 3  # same position, different lane: a different answer
    assert "Gold lane options only" in calls[-1][-1]["content"]


def test_rate_limit_is_429(client):
    from backend.llm.saki import LLMBusy

    class Busy:
        def complete(self, messages):
            raise LLMBusy()
    app.dependency_overrides[get_explainer] = lambda: Busy()
    r = client.post("/api/draft/explain", json={})
    assert r.status_code == 429 and "busy" in r.json()["detail"]
