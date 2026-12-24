"""Draft comparison (backend/engine/matchup.py), on a tiny made-up dataset."""
import pytest

from backend.engine import apply, matchup, new_draft
from backend.engine.data import build_game_data
from backend.engine.draft import SKIP


def hero(slug, lanes, roles=("Fighter",), wr=50.0, peak=None, weak=None, strong_against=()):
    return {"slug": slug, "name": slug.title(), "roles": list(roles), "lanes": lanes, "win_rate": wr,
            "peak_phase": peak, "weak_phase": weak, "countered_by": [],
            "strong_against": [{"slug": s, "edge_pp": e} for s, e in strong_against]}


@pytest.fixture
def toy():
    return build_game_data({"heroes": [
        hero("tank", ["Roam"], roles=["Tank"], wr=52.0, peak="early", strong_against=[("sin1", 3.0)]),
        hero("mage", ["Mid"], roles=["Mage"], peak="early"),
        hero("mm", ["Gold"], roles=["Marksman"], peak="late"),
        hero("sin1", ["Jungle"], roles=["Assassin"], weak="early", strong_against=[("mm", 2.5)]),
        hero("sin2", ["Mid"], roles=["Assassin"], wr=49.0),
        hero("sin3", ["Mid"], roles=["Assassin"]),
        hero("spare", ["EXP"]),
    ]})


def draft(data, blue, red):
    """MPL draft with every ban skipped; picks follow the MPL order bp rp rp bp bp rp."""
    s = new_draft("mpl")
    for _ in range(6):
        s = apply(s, SKIP, data)
    order = ["b", "r", "r", "b", "b", "r"]
    queues = {"b": list(blue), "r": list(red)}
    for side in order:
        if not queues[side]:
            break
        s = apply(s, queues[side].pop(0), data)
    return s


def test_no_verdict_until_both_sides_pick(toy):
    m = matchup(draft(toy, ["tank"], []), toy)
    assert m["verdict"] is None
    assert m["blue"]["factors"] == {"meta": 0.6}   # 0.3 x (52 - 50)
    assert m["red"].pop("comp")["name"] is None
    assert m["red"] == {"score": 0.0, "factors": {}, "evidence": [], "plan": []}


def test_scores_factors_and_verdict(toy):
    # Blue: tank, mage, mm. Red: sin1, sin2, sin3 (sin2 and sin3 both want Mid).
    m = matchup(draft(toy, ["tank", "mage", "mm"], ["sin1", "sin2", "sin3"]), toy)
    assert m["blue"]["factors"] == {"counters": 3.0, "meta": 0.6}
    assert m["red"]["factors"] == {"counters": 2.5, "lane": -4.0, "meta": -0.3}
    for side in ("blue", "red"):  # factors add up to the score
        assert m[side]["score"] == round(sum(m[side]["factors"].values()), 2)
    assert m["margin"] == round(3.6 - (-1.8), 2)
    assert m["verdict"] == "blue"


def test_close_drafts_are_even(toy):
    m = matchup(draft(toy, ["spare"], ["sin3"]), toy)
    assert m["margin"] == 0.0
    assert m["verdict"] == "even"


def test_blue_game_plan(toy):
    plan = matchup(draft(toy, ["tank", "mage", "mm"], ["sin1", "sin2", "sin3"]), toy)["blue"]["plan"]
    assert plan == [
        {"type": "timing", "phase": "early", "heroes": ["tank", "mage"], "enemies_weak": ["sin1"]},
        {"type": "key_matchup", "hero": "tank", "target": "sin1", "edge_pp": 3.0},
        {"type": "watch_out", "hero": "sin1", "target": "mm", "edge_pp": 2.5},
        {"type": "teamfight", "heroes": ["tank", "mage"]},
        {"type": "protect_carry", "heroes": ["mm"], "guards": ["tank"]},
    ]


def test_red_game_plan(toy):
    plan = matchup(draft(toy, ["tank", "mage", "mm"], ["sin1", "sin2", "sin3"]), toy)["red"]["plan"]
    types = [t["type"] for t in plan]
    assert "timing" not in types  # no red pick has a known peak phase
    assert {"type": "pickoff", "heroes": ["sin1", "sin2", "sin3"]} in plan
    assert {"type": "no_frontline", "heroes": []} in plan


def test_tied_phases_give_no_timing_tip(toy):
    plan = matchup(draft(toy, ["tank", "mm"], ["sin1", "sin2"]), toy)["blue"]["plan"]  # one early, one late
    assert all(t["type"] != "timing" for t in plan)
