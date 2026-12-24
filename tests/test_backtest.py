"""The backtest's maths (scripts/backtest.py), on made-up games with known answers."""
import json
from datetime import datetime

import pytest

from backend.engine.data import PRO_SOURCES, build_game_data
from scripts.backtest import auc, factor_leads, game_date, pro_leads, rate, verdict_hits


def hero(slug, lane, wr=50.0, beats=()):
    return {"slug": slug, "name": slug, "roles": ["Fighter"], "lanes": [lane], "win_rate": wr,
            "countered_by": [], "strong_against": [{"slug": s, "edge_pp": e} for s, e in beats]}


HEROES = {"heroes": [hero("a", "EXP", wr=52.0, beats=[("c", 3.0)]), hero("b", "Mid"),
                     hero("c", "EXP"), hero("d", "EXP")]}


def game(blue, red, winner="blue"):
    return {"winner": winner, "blue": {"picks": blue, "bans": []}, "red": {"picks": red, "bans": []}}


def test_auc_knows_perfect_backwards_and_useless():
    won = [True, True, False, False]
    assert auc([4, 3, 2, 1], won)[0] == 1.0
    assert auc([1, 2, 3, 4], won)[0] == 0.0
    assert auc([5, 5, 5, 5], won)[0] == 0.5
    with pytest.raises(ValueError):
        auc([1, 2], [True, True])


def test_verdict_hits_skip_even_drafts():
    # +3 and blue won: hit. -3 and blue won: miss. +1 is "even". Exactly 2 counts as a favourite.
    assert verdict_hits([3, -3, 1, 2], [True, True, True, False]) == [True, False, False]
    assert rate([True, False])[0] == 0.5


def test_factor_leads_are_blue_minus_red():
    data = build_game_data(HEROES)
    leads = factor_leads(game(["a", "b"], ["c", "d"]), data)
    assert leads == pytest.approx({"counters": 3.0, "meta": 0.6, "lane": 4.0, "total": 7.6})
    flipped = factor_leads(game(["c", "d"], ["a", "b"]), data)
    assert flipped == pytest.approx({k: -v for k, v in leads.items()})


def test_pro_leads_ignore_small_samples():
    data = build_game_data(HEROES, {"games": [game(["a", "b"], ["c", "d"])] * 2})
    new = game(["a", "b"], ["c", "d"])
    assert pro_leads(new, data, min_games=2)["duos"] == 100.0  # +50 for a+b, -50 for c+d
    assert pro_leads(new, data, min_games=3)["duos"] == 0


def test_every_committed_game_has_a_readable_date():
    assert game_date({"date": "August 21,2026 - 15:00"}) == datetime(2026, 8, 21)
    assert game_date({"date": "Sep 11, 2026 - 15:00"}) == datetime(2026, 9, 11)
    for path in PRO_SOURCES.values():
        for g in json.loads(path.read_text(encoding="utf-8"))["games"]:
            game_date(g)
