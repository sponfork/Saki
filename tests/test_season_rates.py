"""Tests for scraper.season_rates, on a small hand-written page."""
from datetime import date

import pytest

from scraper.season_rates import ParseError, parse_rates, window_start

PAGE = r"""<p>Season 43 · Patch 2.2.38a</p><span>Last 7 Days</span>
<script>self.__next_f.push([1,"[\"$\",null,{\"heroes\":[{\"slug\":\"masha\",\"name\":\"Masha\",\"winRate\":54.6},{\"slug\":\"change\",\"name\":\"Chang'e\",\"winRate\":50.26}],\"x\":1}]"])</script>"""


def test_parse_rates():
    assert parse_rates(PAGE) == {"masha": 54.6, "change": 50.3}


@pytest.mark.parametrize("old, new", [("Season 43", "Season 42"), ("Last 7 Days", "Last 30 Days"), ("heroes", "champs")])
def test_refuses_an_unexpected_page(old, new):
    with pytest.raises(ParseError):
        parse_rates(PAGE.replace(old, new))


def test_window_must_start_after_the_reset():
    assert window_start(date(2026, 12, 25)) == "2026-12-18"
    with pytest.raises(ParseError):
        window_start(date(2026, 12, 20))
