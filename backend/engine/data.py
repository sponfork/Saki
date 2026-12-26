"""Load heroes.json + hero_tags.json + pro_matches.json into a structure the engine can query quickly."""
import json
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from functools import lru_cache

from backend.engine.comps import COMPS, hero_fit
from scraper.paths import HERO_TAGS, HEROES, PRO_MATCHES, SEASON_MATCHES, SEASON_RATES

# Which pro games a format learns from (`pro_data` in formats.json).
PRO_SOURCES = {"mpl": PRO_MATCHES, "season": SEASON_MATCHES}

# Liquipedia lists a team's picks lane by lane, in this order. Only trusted for files that say
# "picks_in_lane_order" (checked against single-lane heroes in tests/test_liquipedia_parse.py).
PICK_ORDER = ("EXP", "Jungle", "Mid", "Gold", "Roam")
MIN_LANE_GAMES = 10  # with fewer pro picks, a lane nobody played proves nothing
MIN_LANE_SHARE = 0.1  # a lane needs this share of the hero's pro picks; less is a one-off, not a flex


@dataclass(frozen=True)
class Hero:
    slug: str
    name: str
    roles: tuple[str, ...]
    lanes: tuple[str, ...]       # the lanes to suggest the hero for (see played_lanes)
    win_rate: float              # overall ranked win rate, %
    peak_phase: str | None = None
    weak_phase: str | None = None
    title: str = ""
    tags: tuple[str, ...] = ()   # what the hero does, see comps.py
    tags_checked: bool = False   # the owner confirmed them
    all_lanes: tuple[str, ...] = ()  # every lane mlbbhub lists, also ones pros never use


@dataclass(frozen=True)
class ProStats:
    picks: int = 0
    bans: int = 0
    wins: int = 0

    def presence(self, total_games: int) -> float:
        """Share of pro games where this hero was picked or banned (0..1)."""
        return (self.picks + self.bans) / total_games if total_games else 0.0


@dataclass
class GameData:
    heroes: dict[str, Hero]
    # beats[(a, b)] = win-rate points hero a gains when facing hero b (only measured pairs).
    beats: dict[tuple[str, str], float] = field(default_factory=dict)
    pro: dict[str, ProStats] = field(default_factory=dict)
    pro_games: int = 0
    pro_label: str = "MPL"  # what evidence calls these games
    # duos[(a, b)] = [games, wins] for heroes a < b picked on the same team in pro games.
    duos: dict[tuple[str, str], list[int]] = field(default_factory=dict)
    # typical_fit[comp] = the average hero's fit. Some comps ask for common tags, so a team is
    # judged against this (see comps.shares).
    typical_fit: dict[str, float] = field(default_factory=dict)
    # Picks + bans per hero, to spot heroes pros don't touch. "mpl" counts all our pro games;
    # "season" counts only games after the reset, like everything else it uses.
    seen: dict[str, int] = field(default_factory=dict)
    seen_games: int = 0

    def tags(self, slugs: list[str]) -> list[tuple[str, ...]]:
        return [self.heroes[s].tags for s in slugs]

    def edge(self, a: str, b: str) -> float:
        """How much a beats b, in pp. 0.0 when the pair was not measured."""
        return self.beats.get((a, b), 0.0)

    def duo(self, a: str, b: str) -> tuple[int, int]:
        """(games, wins) for a and b picked on the same pro team. (0, 0) when never seen together."""
        games, wins = self.duos.get((a, b) if a < b else (b, a), (0, 0))
        return games, wins

    def presence(self, slug: str) -> float:
        return self.pro.get(slug, ProStats()).presence(self.pro_games)


def played_lanes(lanes: list[str], slug: str, pro_json: dict | None) -> tuple[str, ...]:
    """The hero's lanes minus those pros (almost) never use, e.g. Aulus: Jungle/EXP -> Jungle.

    mlbbhub's lanes describe normal ranked games. A hero's pro presence is earned in the lanes
    pros play, so it must not recommend the hero somewhere else.
    """
    if not (pro_json or {}).get("picks_in_lane_order"):
        return tuple(lanes)
    seen = [PICK_ORDER[g[side]["picks"].index(slug)] for g in pro_json["games"]
            for side in ("blue", "red") if slug in g[side]["picks"]]
    if len(seen) < MIN_LANE_GAMES:
        return tuple(lanes)
    return tuple(x for x in lanes if seen.count(x) >= MIN_LANE_SHARE * len(seen)) or tuple(lanes)


def build_game_data(heroes_json: dict, pro_json: dict | None = None,
                    tags_json: dict | None = None, all_pro: Sequence[dict] = (),
                    season_rates: dict | None = None, pro_lanes: bool = True) -> GameData:
    """pro_lanes: suggest heroes only for the lanes pros play them in. False keeps mlbbhub's lanes (Ranked).
    season_rates: season_win_rates.json, to use nothing measured before the season reset. Its win
    rates replace mlbbhub's older ones; counter edges and game phases have no post-reset version, so
    they are left out."""
    tags = (tags_json or {}).get("heroes", {})
    heroes = {
        h["slug"]: Hero(h["slug"], h["name"], tuple(h["roles"]),
                        played_lanes(h["lanes"], h["slug"], pro_json) if pro_lanes else tuple(h["lanes"]),
                        season_rates["win_rates"][h["slug"]] if season_rates else h["win_rate"],
                        None if season_rates else h.get("peak_phase"),
                        None if season_rates else h.get("weak_phase"), h.get("title", ""),
                        tuple(tags.get(h["slug"], {}).get("tags", ())), tags.get(h["slug"], {}).get("checked", False),
                        tuple(h["lanes"]))
        for h in heroes_json["heroes"]
    }
    typical_fit = {c: sum(hero_fit(h.tags, c) for h in heroes.values()) / len(heroes) for c in COMPS}

    # Each matchup can appear twice: on the loser's page (countered_by) and on the
    # winner's page (strong_against). Same snapshot -> same number; average just in case.
    seen: dict[tuple[str, str], list[float]] = {}
    for h in heroes_json["heroes"]:
        for e in h["countered_by"]:
            seen.setdefault((e["slug"], h["slug"]), []).append(e["edge_pp"])
        for e in h["strong_against"]:
            seen.setdefault((h["slug"], e["slug"]), []).append(e["edge_pp"])
    beats = {} if season_rates else {pair: round(sum(v) / len(v), 2) for pair, v in seen.items()}

    counts: dict[str, dict[str, int]] = {}
    duos: dict[tuple[str, str], list[int]] = {}
    games = (pro_json or {}).get("games", [])
    for g in games:
        for side in ("blue", "red"):
            team = sorted(g[side]["picks"])
            for i, a in enumerate(team):
                for b in team[i + 1:]:
                    d = duos.setdefault((a, b), [0, 0])
                    d[0] += 1
                    d[1] += g["winner"] == side
            for slug in g[side]["picks"]:
                c = counts.setdefault(slug, {"picks": 0, "bans": 0, "wins": 0})
                c["picks"] += 1
                c["wins"] += g["winner"] == side
            for slug in g[side]["bans"]:
                counts.setdefault(slug, {"picks": 0, "bans": 0, "wins": 0})["bans"] += 1
    pro = {slug: ProStats(**c) for slug, c in counts.items()}

    all_games = [g for p in all_pro for g in p["games"]]
    appearances = Counter(slug for g in all_games for side in ("blue", "red") for kind in ("picks", "bans")
                          for slug in g[side][kind])

    return GameData(heroes=heroes, seen=dict(appearances), seen_games=len(all_games), beats=beats, pro=pro, pro_games=len(games),
                    pro_label=(pro_json or {}).get("label", "MPL"), duos=duos, typical_fit=typical_fit)


@lru_cache(maxsize=None)
def load_game_data(source: str = "mpl") -> GameData:
    """Heroes + one set of pro games. Each is loaded once per process (lru_cache).

    source: a PRO_SOURCES key, or "mpl_pro_lanes" = the MPL games with heroes only in the lanes pros
    play them in (Tournament). Plain "mpl" keeps the ranked lanes, for Ranked and the hero pages.
    """
    with open(HEROES, encoding="utf-8") as f:
        heroes_json = json.load(f)
    pro = {}
    for name, path in PRO_SOURCES.items():
        with open(path, encoding="utf-8") as f:
            pro[name] = json.load(f)
    with open(HERO_TAGS, encoding="utf-8") as f:
        tags_json = json.load(f)
    if source == "season":
        with open(SEASON_RATES, encoding="utf-8") as f:
            return build_game_data(heroes_json, pro[source], tags_json, [pro[source]], json.load(f))
    if source not in ("mpl", "mpl_pro_lanes"):
        raise ValueError(f"unknown pro data {source!r}")
    return build_game_data(heroes_json, pro["mpl"], tags_json, list(pro.values()), pro_lanes=source == "mpl_pro_lanes")
