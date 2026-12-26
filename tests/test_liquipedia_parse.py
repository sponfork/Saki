"""Tests for scraper.liquipedia_parse, using a small hand-written wikitext sample."""
import json

import pytest

from backend.engine.data import PICK_ORDER
from scraper.liquipedia_parse import ParseError, iso_date, make_resolver, parse_alias_table, parse_wikitext
from scraper.liquipedia import SEASON_FROM
from scraper.names import normalize_name
from scraper.paths import HEROES, PRO_MATCHES, SEASON_MATCHES

ALIASES_LUA = """return {
\t['yss'] = 'Yi Sun-shin',
\t['xb'] = 'X.Borg',
\t['val'] = 'Valentina',
}"""

HEROES_BY_KEY = {normalize_name(n): s for n, s in [
    ("Yi Sun-shin", "yi-sun-shin"), ("X.Borg", "x-borg"), ("Valentina", "valentina"),
    ("Popol and Kupa", "popol-and-kupa"), ("Kimmy", "kimmy"), ("Atlas", "atlas"),
    ("Fanny", "fanny"), ("Freya", "freya"), ("Yu Zhong", "yu-zhong"), ("Chou", "chou"),
    ("Kalea", "kalea"), ("Nolan", "nolan"),
]}

WIKITEXT = """
    |date=November 4, 2026 - 14:30 {{Abbr/ICT}}
    |map1={{Map|vod=https://example.com
        |team1side=red |team2side=blue |length=24:23 |winner=2 |mapmode=rw
        |t1h1=yi sun shin |t1h2=x.borg |t1h3=val |t1h4=popol and kupa |t1h5=kimmy
        |t2h1=yss |t2h2=xb |t2h3=atlas |t2h4=yu zhong |t2h5=chou
        |t1b1=fanny |t1b2=kalea
        |t2b1=freya |t2b2=nolan
    }}
    |map2={{Map|finished=skip
    }}
"""


@pytest.fixture
def resolve():
    return make_resolver(parse_alias_table(ALIASES_LUA), HEROES_BY_KEY)


def test_alias_table():
    assert parse_alias_table(ALIASES_LUA)["yss"] == "Yi Sun-shin"


def test_resolves_full_names_with_spaces_and_dots(resolve):
    assert resolve("yi sun shin") == "yi-sun-shin"
    assert resolve("x.borg") == "x-borg"
    assert resolve("popol and kupa") == "popol-and-kupa"


def test_resolves_aliases(resolve):
    assert resolve("yss") == "yi-sun-shin"
    assert resolve("val") == "valentina"


def test_unknown_hero_raises(resolve):
    with pytest.raises(ParseError):
        resolve("notahero")


def test_parse_game(resolve):
    games = parse_wikitext(WIKITEXT, "ID", resolve)
    assert len(games) == 1  # map2 was skipped
    g = games[0]
    assert g["winner"] == "blue"  # winner=2 and team2 is blue
    assert g["date"] == "November 4, 2026 - 14:30"
    assert g["red"]["picks"] == ["yi-sun-shin", "x-borg", "valentina", "popol-and-kupa", "kimmy"]
    assert g["blue"]["picks"] == ["yi-sun-shin", "x-borg", "atlas", "yu-zhong", "chou"]
    assert g["red"]["bans"] == ["fanny", "kalea"]


def test_side_names_are_case_insensitive(resolve):
    """MPL Malaysia writes team1side=Blue."""
    text = WIKITEXT.replace("team1side=red", "team1side=Red").replace("team2side=blue", "team2side=Blue")
    assert parse_wikitext(text, "MY", resolve)[0]["winner"] == "blue"


def test_repeated_ban_typos_are_dropped(resolve):
    """Wiki typos: red lists fanny twice, and blue also bans kalea, which red already banned."""
    text = WIKITEXT.replace("|t1b2=kalea", "|t1b2=kalea |t1b3=fanny").replace("|t2b2=nolan", "|t2b2=kalea")
    g = parse_wikitext(text, "ID", resolve)[0]
    assert g["blue"]["bans"] == ["freya", "kalea"]  # blue is checked first, so it keeps kalea
    assert g["red"]["bans"] == ["fanny"]


def test_committed_game_counts_match_liquipedia():
    """Liquipedia's statistics pages say: regular season ID 174, PH 134, MY 136 games played;
    playoffs ID 41, PH 38, MY 34."""
    with open(PRO_MATCHES, encoding="utf-8") as f:
        games = json.load(f)["games"]
    per_region = {r: sum(g["region"] == r for g in games) for r in ("ID", "PH", "MY")}
    assert per_region == {"ID": 174 + 41, "PH": 134 + 38, "MY": 136 + 34}


def test_iso_date_handles_the_wikis_spacing():
    assert iso_date("December 17, 2026 - 13:10") == "2026-12-17"
    assert iso_date("Sep 5 ,2026 - 14:30") == iso_date("September 5,2026") == "2026-09-05"
    with pytest.raises(ParseError):
        iso_date("soon")


def test_unplayed_maps_are_skipped(resolve):
    assert parse_wikitext(WIKITEXT.replace("winner=2", "winner="), "M8", resolve) == []


def test_season_picks_are_in_lane_order():
    """The engine reads lanes from pick order, so check it with heroes who have only one lane."""
    heroes = json.loads(HEROES.read_text(encoding="utf-8"))["heroes"]
    only = {h["slug"]: h["lanes"][0] for h in heroes if len(h["lanes"]) == 1}
    games = json.loads(SEASON_MATCHES.read_text(encoding="utf-8"))["games"]
    hits = [only[s] == lane for g in games for side in ("blue", "red")
            for s, lane in zip(g[side]["picks"], PICK_ORDER) if s in only]
    assert sum(hits) / len(hits) > 0.9


def test_mpl_picks_are_in_lane_order():
    """Heroes who only play Jungle or Gold sit in that slot. EXP and Roam heroes match less often
    because pros move them on purpose (Belerick EXP, Rafaela Mid), not because the order is loose."""
    heroes = json.loads(HEROES.read_text(encoding="utf-8"))["heroes"]
    only = {h["slug"]: h["lanes"][0] for h in heroes if h["lanes"] in (["Jungle"], ["Gold"])}
    data = json.loads(PRO_MATCHES.read_text(encoding="utf-8"))
    hits = [only[s] == lane for g in data["games"] for side in ("blue", "red")
            for s, lane in zip(g[side]["picks"], PICK_ORDER) if s in only]
    assert data["picks_in_lane_order"] and sum(hits) / len(hits) > 0.97


def test_season_games_are_all_after_the_reset():
    with open(SEASON_MATCHES, encoding="utf-8") as f:
        games = json.load(f)["games"]
    assert games and min(iso_date(g["date"]) for g in games) >= SEASON_FROM


@pytest.mark.parametrize("path, at_least", [(PRO_MATCHES, 100), (SEASON_MATCHES, 50)])
def test_committed_pro_matches_reference_real_heroes(path, at_least):
    with open(HEROES, encoding="utf-8") as f:
        slugs = {h["slug"] for h in json.load(f)["heroes"]}
    with open(path, encoding="utf-8") as f:
        games = json.load(f)["games"]
    assert len(games) >= at_least
    for g in games:
        assert g["winner"] in ("blue", "red")
        heroes = []
        for side in ("blue", "red"):
            assert len(g[side]["picks"]) == 5
            heroes += g[side]["picks"] + g[side]["bans"]
        assert set(heroes) <= slugs
        assert len(heroes) == len(set(heroes)), "a hero appears twice in one game"
