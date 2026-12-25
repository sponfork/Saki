"""Consistency checks on the committed data/heroes.json (what the website will load)."""
import json

import pytest

from scraper.paths import HEROES

VALID_ROLES = {"Fighter", "Mage", "Assassin", "Tank", "Marksman", "Support"}
VALID_LANES = {"EXP", "Jungle", "Roam", "Mid", "Gold"}
VALID_PHASES = {None, "early", "mid", "late"}


@pytest.fixture(scope="module")
def data():
    with open(HEROES, encoding="utf-8") as f:
        return json.load(f)


def test_every_referenced_hero_has_a_page(data):
    assert data["heroes_without_page"] == []
    slugs = {h["slug"] for h in data["heroes"]}
    for h in data["heroes"]:
        for e in h["countered_by"] + h["strong_against"]:
            assert e["slug"] in slugs, (h["slug"], e["slug"])


def test_slugs_and_names_unique(data):
    slugs = [h["slug"] for h in data["heroes"]]
    names = [h["name"] for h in data["heroes"]]
    assert len(slugs) == len(set(slugs))
    assert len(names) == len(set(names))


def test_fields_valid(data):
    for h in data["heroes"]:
        assert h["roles"] and set(h["roles"]) <= VALID_ROLES, h["slug"]
        assert h["lanes"] and set(h["lanes"]) <= VALID_LANES, h["slug"]
        assert h["peak_phase"] in VALID_PHASES and h["weak_phase"] in VALID_PHASES
        assert 30 < h["win_rate"] < 70
        for e in h["countered_by"] + h["strong_against"]:
            assert 0 < e["edge_pp"] < 20
            assert e["slug"] != h["slug"]


def test_expected_size(data):
    # 134 heroes on mlbbhub as of Dec 2026 (Dori is the newest). Update when new heroes release.
    assert len(data["heroes"]) >= 134
    assert sum(len(h["countered_by"]) for h in data["heroes"]) >= 1800


def test_single_snapshot_and_lists_agree(data):
    """A full re-scrape gives one date, and 'A counters B' (B's page) equals 'A strong against B' (A's page).
    If this fails, pages from different scrapes were mixed: run `python -m scraper.mlbbhub --all`."""
    assert len({h["data_updated"] for h in data["heroes"]}) == 1
    countered = {(e["slug"], h["slug"]): e["edge_pp"] for h in data["heroes"] for e in h["countered_by"]}
    strong = {(h["slug"], e["slug"]): e["edge_pp"] for h in data["heroes"] for e in h["strong_against"]}
    assert all(countered[k] == strong[k] for k in countered.keys() & strong.keys())
