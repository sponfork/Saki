"""Tests for scraper.mlbbhub.split_page, scraper.parse and scraper.names.

Fixture pages (tests/fixtures/mlbbhub_pages.json) are real pages from December 25, 2026, cut down to
the parts the parser reads. They include:
  argus           - peaks late, dips early; has "Better Than Usual" counters (edge, but Argus still wins)
  dori            - the newest hero; no measured game phase; five unmeasured "likely counters"
  minotaur        - two roles
  popol-and-kupa  - one hero whose name contains "and"; two lanes
  x-borg, change  - display names with punctuation
"""
import json
from pathlib import Path

import pytest

from scraper.mlbbhub import split_page
from scraper.names import normalize_name, slugify
from scraper.parse import ParseError, build_heroes, collect_lanes, parse_lists, parse_page

FIXTURES = Path(__file__).parent / "fixtures" / "mlbbhub_pages.json"


@pytest.fixture(scope="module")
def pages():
    with open(FIXTURES, encoding="utf-8") as f:
        return {p["hero"]: p for p in json.load(f)}


@pytest.fixture(scope="module")
def lanes(pages):
    return collect_lanes(list(pages.values()))


@pytest.fixture(scope="module")
def parsed(pages, lanes):
    return {slug: parse_page(slug, p["text"], p["flight"], lanes) for slug, p in pages.items()}


# --- names -----------------------------------------------------------------

@pytest.mark.parametrize("a,b", [
    ("X.Borg", "x-borg"),
    ("Yi Sun-shin", "yi-sun-shin"),
    ("Lapu-Lapu", "lapu lapu"),
    ("Chang'e", "change"),
    ("Popol and Kupa", "popol-and-kupa"),
])
def test_normalize_name_matches_spellings(a, b):
    assert normalize_name(a) == normalize_name(b)


def test_slugify():
    assert slugify("Popol and Kupa") == "popol-and-kupa"
    assert slugify("X.Borg") == "x-borg"
    assert slugify("Chang'e") == "change"


# --- downloaded page -------------------------------------------------------

def test_split_page():
    page = (r'<p>Chang&#x27;e  <b>50.1</b></p><script>self.__next_f.push([1,"a:{\"name\":\"X"])</script>'
            r'<style>p{}</style><script>self.__next_f.push([1,".Borg\"}\n"])</script>')
    text, flight = split_page(page)
    assert text.split() == ["Chang'e", "50.1"]
    assert flight == 'a:{"name":"X.Borg"}\n'     # one value can be split over two scripts


# --- single pages ----------------------------------------------------------

def test_dori(parsed):
    h = parsed["dori"]
    assert (h["name"], h["title"], h["roles"], h["lanes"], h["win_rate"], h["data_updated"]) == (
        "Dori", "Shepherd of Smiles", ["Mage"], ["Mid"], 47.3, "December 25, 2026")
    assert (len(h["countered_by"]), len(h["strong_against"])) == (26, 55)
    assert h["strong_against"][0] == {"name": "Alpha", "edge_pp": 8.3}
    assert (h["peak_phase"], h["weak_phase"]) == (None, None)


def test_likely_counters_are_ignored(parsed, pages):
    # The site lists Benedetta as a likely counter of Dori, with no measured edge.
    assert "Benedetta" in [e["name"] for e in parse_lists("dori", pages["dori"]["flight"])["estimated"]]
    assert "Benedetta" not in [e["name"] for e in parsed["dori"]["countered_by"]]


def test_counters_that_still_lose_are_kept(parsed):
    # Barats does better than usual into Argus: a real edge, even though Argus wins most of those games.
    assert parsed["argus"]["countered_by"][0] == {"name": "Barats", "edge_pp": 3.4}


def test_phases(parsed):
    assert (parsed["argus"]["peak_phase"], parsed["argus"]["weak_phase"]) == ("late", "early")


def test_dual_role_and_lane(parsed):
    assert parsed["minotaur"]["roles"] == ["Tank", "Support"]
    assert parsed["popol-and-kupa"]["lanes"] == ["Jungle", "Gold"]


def test_display_names_with_punctuation(parsed):
    assert [parsed[s]["name"] for s in ("x-borg", "change", "popol-and-kupa")] == ["X.Borg", "Chang'e", "Popol and Kupa"]


def test_lists_sorted_by_edge(parsed):
    for h in parsed.values():
        for field in ("countered_by", "strong_against"):
            edges = [e["edge_pp"] for e in h[field]]
            assert edges == sorted(edges, reverse=True), (h["slug"], field)


def test_count_mismatch_raises(pages, lanes):
    p = pages["dori"]
    with pytest.raises(ParseError, match="site says"):
        parse_page("dori", p["text"].replace("Counters 31 ", "Counters 32 "), p["flight"], lanes)


def test_missing_lane_or_lists_raise(pages):
    p = pages["dori"]
    with pytest.raises(ParseError, match="lane_overrides"):
        parse_page("dori", p["text"], p["flight"], {})
    with pytest.raises(ParseError, match="layout"):
        parse_lists("dori", "nothing here")


# --- cross-page ------------------------------------------------------------

def test_build_heroes_resolves_slugs(pages):
    data = build_heroes(list(pages.values()))
    assert {h["slug"] for h in data["heroes"]} == set(pages)
    for h in data["heroes"]:
        for e in h["countered_by"] + h["strong_against"]:
            assert set(e) == {"slug", "edge_pp"}
            assert " and " not in e["slug"].replace("-", " ") or e["slug"] == "popol-and-kupa"
