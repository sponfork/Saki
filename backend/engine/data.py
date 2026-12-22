"""Load heroes.json + pro_matches.json into a structure the engine can query quickly."""
import json
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from scraper.paths import HEROES, PRO_MATCHES


@dataclass(frozen=True)
class Hero:
    slug: str
    name: str
    roles: tuple[str, ...]
    lanes: tuple[str, ...]
    win_rate: float              # overall ranked win rate, %
    peak_phase: str | None = None
    weak_phase: str | None = None
    title: str = ""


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
    # duos[(a, b)] = [games, wins] for heroes a < b picked on the same team in pro games.
    duos: dict[tuple[str, str], list[int]] = field(default_factory=dict)

    def edge(self, a: str, b: str) -> float:
        """How much a beats b, in pp. 0.0 when the pair was not measured."""
        return self.beats.get((a, b), 0.0)

    def duo(self, a: str, b: str) -> tuple[int, int]:
        """(games, wins) for a and b picked on the same pro team. (0, 0) when never seen together."""
        games, wins = self.duos.get((a, b) if a < b else (b, a), (0, 0))
        return games, wins

    def presence(self, slug: str) -> float:
        return self.pro.get(slug, ProStats()).presence(self.pro_games)


def build_game_data(heroes_json: dict, pro_json: dict | None = None) -> GameData:
    heroes = {
        h["slug"]: Hero(h["slug"], h["name"], tuple(h["roles"]), tuple(h["lanes"]),
                        h["win_rate"], h.get("peak_phase"), h.get("weak_phase"), h.get("title", ""))
        for h in heroes_json["heroes"]
    }

    # Each matchup can appear twice: on the loser's page (countered_by) and on the
    # winner's page (strong_against). Same snapshot -> same number; average just in case.
    seen: dict[tuple[str, str], list[float]] = {}
    for h in heroes_json["heroes"]:
        for e in h["countered_by"]:
            seen.setdefault((e["slug"], h["slug"]), []).append(e["edge_pp"])
        for e in h["strong_against"]:
            seen.setdefault((h["slug"], e["slug"]), []).append(e["edge_pp"])
    beats = {pair: round(sum(v) / len(v), 2) for pair, v in seen.items()}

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

    return GameData(heroes=heroes, beats=beats, pro=pro, pro_games=len(games), duos=duos)


@lru_cache(maxsize=1)
def load_game_data(heroes_path: Path = HEROES, pro_path: Path = PRO_MATCHES) -> GameData:
    """Load once per process (lru_cache), so API requests don't re-read the files."""
    with open(heroes_path, encoding="utf-8") as f:
        heroes_json = json.load(f)
    with open(pro_path, encoding="utf-8") as f:
        pro_json = json.load(f)
    return build_game_data(heroes_json, pro_json)
