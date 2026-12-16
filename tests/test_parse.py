"""Tests for scraper.parse and scraper.names.

Fixture pages (tests/fixtures/mlbbhub_pages.json) are real raw pages chosen for tricky cases:
Refreshed from the Dec 2026 page layout (mlbbhub dropped "RANKED DATA" and "Who counters X").
  silvanna        - long list (15 counters)
  brody           - unmeasured KIT MATCHUPS section must be ignored; ad text glued onto "peaks here"
  vexana          - no measured game phase
  minotaur        - two roles; the page names no lane at all
  popol-and-kupa  - one hero whose name contains "and"; two lanes
  x-borg          - display name with a dot; longest lists (20 / 16)
  kagura          - lane only from the small hints (no "Also in Kagura's lane")
"""
import json
from pathlib import Path

import pytest

from scraper.names import normalize_name, slugify
from scraper.parse import ParseError, build_heroes, parse_lanes, parse_page, parse_ranked_list

FIXTURES = Path(__file__).parent / "fixtures" / "mlbbhub_pages.json"


@pytest.fixture(scope="module")
def pages():
    with open(FIXTURES, encoding="utf-8") as f:
        return {p["hero"]: p["raw_text"] for p in json.load(f)}


@pytest.fixture(scope="module")
def parsed(pages):
    return {slug: parse_page(slug, text) for slug, text in pages.items()}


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


# --- single pages ----------------------------------------------------------

def test_silvanna_keeps_every_counter(parsed):
    h = parsed["silvanna"]
    assert len(h["countered_by"]) == 15
    assert h["countered_by"][0] == {"name": "Edith", "edge_pp": 3.7}
    assert h["countered_by"][2] == {"name": "Barats", "edge_pp": 3.1}
    assert h["countered_by"][-1] == {"name": "Sora", "edge_pp": 1.7}
    assert len(h["strong_against"]) == 6
    assert h["strong_against"][0] == {"name": "Valentina", "edge_pp": 2.8}


def test_header_fields(parsed):
    h = parsed["silvanna"]
    assert (h["name"], h["title"], h["roles"], h["lanes"], h["win_rate"]) == (
        "Silvanna", "Imperial Knightess", ["Fighter"], ["EXP"], 51.8)
    assert (h["peak_phase"], h["weak_phase"]) == ("late", "early")


def test_dual_role(parsed):
    assert parsed["minotaur"]["roles"] == ["Tank", "Support"]


def test_dual_lane(parsed):
    assert parsed["popol-and-kupa"]["lanes"] == ["Jungle", "Gold"]


def test_kit_matchups_ignored(parsed, pages):
    # Kit matchups (e.g. Marcel) are unmeasured; they must not leak into countered_by.
    assert "KIT MATCHUPS" in pages["brody"]
    names = [e["name"] for e in parsed["brody"]["countered_by"]]
    assert "Marcel" not in names
    assert len(names) == 5


def test_no_phase_separation(parsed):
    assert parsed["vexana"]["peak_phase"] is None
    assert parsed["vexana"]["weak_phase"] is None


def test_phase_with_glued_ad_text(parsed, pages):
    assert "peaks hereTry Action Games" in pages["brody"]
    assert parsed["brody"]["peak_phase"] == "early"


def test_lane_from_hints(parsed, pages):
    assert "'s lane (" not in pages["kagura"]
    assert parsed["kagura"]["lanes"] == ["Mid"]


def test_lane_from_override_file(parsed, pages):
    # Minotaur's page names no lane, so it comes from scraper/lane_overrides.json.
    assert "'s lane (" not in pages["minotaur"] and "LANE COUNTERS FOR" not in pages["minotaur"]
    assert parsed["minotaur"]["lanes"] == ["Roam"]


def test_no_lane_and_no_override_raises():
    with pytest.raises(ParseError, match="lane_overrides"):
        parse_lanes("brand-new-hero", "no lane words here")


def test_display_names_with_punctuation(parsed):
    assert parsed["x-borg"]["name"] == "X.Borg"
    assert parsed["popol-and-kupa"]["name"] == "Popol and Kupa"


def test_lists_sorted_by_edge(parsed):
    for h in parsed.values():
        for field in ("countered_by", "strong_against"):
            edges = [e["edge_pp"] for e in h[field]]
            assert edges == sorted(edges, reverse=True), (h["slug"], field)


def test_count_mismatch_raises():
    broken = "\n3\n1\nKhufra\n\nblurb\n\nwin rate edge of 3.4 percentage points\n"
    stated, entries = parse_ranked_list(broken)
    assert (stated, len(entries)) == (3, 1)  # parse_page turns this mismatch into a ParseError

    with pytest.raises(ParseError):
        parse_ranked_list("no count here")


# --- cross-page ------------------------------------------------------------

def test_build_heroes_resolves_slugs(pages):
    data = build_heroes([{"hero": s, "raw_text": t} for s, t in pages.items()])
    slugs = {h["slug"] for h in data["heroes"]}
    assert slugs == set(pages)
    for h in data["heroes"]:
        for e in h["countered_by"] + h["strong_against"]:
            assert set(e) == {"slug", "edge_pp"}
            assert " and " not in e["slug"].replace("-", " ") or e["slug"] == "popol-and-kupa"
