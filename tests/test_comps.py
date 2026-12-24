"""Team comps (backend/engine/comps.py): the wheel, reading a comp, and the committed hero tags."""
import json

import pytest

from backend.engine import apply, current_step, load_game_data, matchup, new_draft, suggest
from backend.engine.comps import (BEATS, COMPS, NEEDS, TAGS, advantage, gain, hero_fit, missing, named, report,
                                  shares, wheel)
from backend.engine.draft import DraftState
from backend.engine.scoring import score_ban, score_pick
from scraper.paths import HERO_TAGS, HEROES


@pytest.fixture(scope="module")
def data():
    return load_game_data()


def comp_of(data, *slugs):
    return named(data.tags(list(slugs)), data.typical_fit)


# --- the wheel -------------------------------------------------------------

def test_every_comp_beats_two_and_loses_to_two():
    for c in COMPS:
        assert sorted(advantage(c, x) for x in COMPS) == [-2, -1, 0, 1, 2]


def test_wheel_matches_the_video():
    assert BEATS[("poke", "protect")] == BEATS[("engage", "split")] == BEATS[("catch", "engage")] == 2
    assert BEATS[("poke", "catch")] == BEATS[("engage", "poke")] == BEATS[("protect", "engage")] == 1
    assert advantage("engage", "catch") == -2


def test_wheel_of_pure_and_unknown_comps():
    pure = lambda c: {x: float(x == c) for x in COMPS}  # noqa: E731
    even = {c: 0.2 for c in COMPS}
    assert wheel(pure("catch"), pure("engage")) == 2
    assert wheel(pure("catch"), even) == pytest.approx(0)  # an unreadable enemy gives no edge


# --- fit -------------------------------------------------------------------

def test_first_need_counts_twice():
    assert hero_fit(("scaling",), "protect") == 0.5   # 2 of 4 points
    assert hero_fit(("peel",), "protect") == 0.25
    assert hero_fit((), "protect") == 0


def test_gain_rewards_fit_and_filling_gaps():
    team, typical = [("long_cc", "mobile")], {c: 0.25 for c in COMPS}
    assert missing(team, "catch") == ["burst"]
    assert gain(team, ("burst", "mobile"), "catch", typical) == 0.25  # half of (0.5 - 0.25) + half of 1/4
    assert gain(team, ("mobile",), "catch", typical) == 0             # typical fit, nothing new
    assert gain(team, ("peel",), "catch", typical) < 0


def test_untagged_teams_are_open_not_a_crash():
    typical = {c: 0.0 for c in COMPS}
    assert shares([(), ()], typical) == {c: 0.2 for c in COMPS}
    assert report([(), ()], typical)["name"] is None
    assert report([], typical)["missing"] == []


# --- real heroes -----------------------------------------------------------

@pytest.mark.parametrize("comp, picks", [
    ("protect", "layla estes belerick aldous diggie"),
    ("poke", "kimmy pharsa granger lapu-lapu mathilda"),
    ("split", "hayabusa sun zilong chou moskov"),
    ("catch", "franco selena gusion chou beatrix"),
    ("engage", "atlas tigreal kadita lapu-lapu odette"),
])
def test_clear_comps_are_recognised(data, comp, picks):
    assert comp_of(data, *picks.split()) == comp


def test_one_pick_is_never_named(data):
    assert all(comp_of(data, h) is None for h in data.heroes)


def test_tags_file_covers_every_hero_with_known_tags():
    tags = json.loads(HERO_TAGS.read_text(encoding="utf-8"))
    heroes = [h["slug"] for h in json.loads(HEROES.read_text(encoding="utf-8"))["heroes"]]
    assert set(tags["heroes"]) == set(heroes)
    assert set(tags["tags"]) == set(TAGS) == {t for needs in NEEDS.values() for t in needs}
    for slug, h in tags["heroes"].items():
        assert h["tags"] and set(h["tags"]) <= set(TAGS), slug
        assert len(h["tags"]) == len(set(h["tags"])), slug
        assert isinstance(h["checked"], bool), slug


# --- scoring ---------------------------------------------------------------

def pick(data, blue, red, c, fmt="mpl"):
    """Score c as blue's next pick, whatever the turn order (score_pick only reads the picks)."""
    order = "brrbbrrbbr"
    left = {"b": list(blue), "r": list(red)}
    choices = ["skip"] * 6
    for i, s in enumerate(order):
        if i == 6:
            choices += ["skip"] * 4
        if not left[s]:
            break
        choices.append(left[s].pop(0))
    assert not left["b"] and not left["r"], "picks don't follow the draft order"
    return score_pick(DraftState(fmt, tuple(choices)), "blue", c, data)


def evidence(s, kind):
    return next((e for e in s.evidence if e["type"] == kind), None)


def test_plan_prefers_the_hero_that_fits(data):
    team, enemy = ["layla"], ["fanny", "ling"]  # a carry who needs protecting
    estes, natalia = (pick(data, team, enemy, h) for h in ("estes", "natalia"))
    assert estes.factors["plan"] > 0 > natalia.factors["plan"]
    assert evidence(estes, "plan") == {"type": "plan", "comp": "protect", "adds": ["peel"], "fits": "yes"}


def test_wheel_pivots_towards_what_beats_the_enemy(data):
    """Enemy is Engage: a Catch hero moves us the right way, a Split hero the wrong way."""
    team, enemy = ["chou"], ["atlas", "kadita"]
    franco, sun = (pick(data, team, enemy, h) for h in ("franco", "sun"))
    assert franco.factors["wheel"] > 0 > sun.factors["wheel"]
    assert evidence(franco, "wheel") == {"type": "wheel", "comp": "catch", "enemy_comp": "engage",
                                         "advantage": 2, "move": "towards"}


def test_wheel_needs_enemy_picks_and_flex_is_early_only(data):
    first = pick(data, [], [], "zhuxin")
    assert "wheel" not in first.factors and first.factors["flex"] > 0
    late = pick(data, ["layla", "estes", "aldous"], ["fanny", "ling", "atlas", "selena"], "zhuxin")
    assert "flex" not in late.factors


def test_ranked_counts_comps_half(data):
    from backend.engine import FORMATS
    assert (FORMATS["mpl"].comp_weight, FORMATS["ranked_stack"].comp_weight, FORMATS["ranked"].comp_weight) == (1.0, 1.0, 0.5)


def test_ban_denies_the_hero_that_completes_their_comp(data):
    state = DraftState("mpl", ("skip",) * 6 + ("fanny", "layla", "aldous", "ling", "sun", "belerick"))
    ban = score_ban(state, "blue", "estes", data)
    assert ban.factors["enemy_plan"] > 0
    assert evidence(ban, "enemy_plan")["comp"] == "protect"


def test_factors_add_up_and_every_comp_factor_has_evidence(data):
    for fmt in ("mpl", "ranked", "ranked_stack"):
        state = new_draft(fmt)
        while current_step(state):
            top = suggest(state, data, n=20)
            for s in top:
                assert s.score == round(sum(s.factors.values()), 2)
                for k in ("plan", "wheel", "flex", "enemy_plan"):
                    assert (k in s.factors) == (evidence(s, k) is not None), (s.slug, k)
            state = apply(state, top[0].slug, data)


def test_matchup_reports_comps_without_changing_the_margin(data):
    state = DraftState("mpl", ("skip",) * 6 + ("franco", "atlas", "tigreal", "selena", "gusion", "kadita"))
    m = matchup(state, data)
    assert (m["blue"]["comp"]["name"], m["red"]["comp"]["name"], m["comp_edge"]) == ("catch", "engage", 2)
    assert m["margin"] == round(m["blue"]["score"] - m["red"]["score"], 2)
