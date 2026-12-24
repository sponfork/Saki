"""Team comps (backend/engine/comps.py): the wheel, reading a comp, and the committed hero tags."""
import json

import pytest

from backend.engine import load_game_data
from backend.engine.comps import (BEATS, COMPS, NEEDS, TAGS, advantage, hero_fit, missing, named, report,
                                  shares, team_fit, wheel)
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


def test_team_fit_and_missing():
    team = [("long_cc", "mobile")]
    assert missing(team, "catch") == ["burst"]
    assert team_fit(team, "catch") == 0.75
    assert team_fit(team + [("burst", "mobile")], "catch") == 0.5 * (0.75 + 0.5) / 2 + 0.5
    assert team_fit([], "catch") == 0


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
