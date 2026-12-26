"""Check the engine against real pro games: does the side it prefers actually win?

    python -m scripts.backtest                  (557 MPL games)
    python -m scripts.backtest --source season  (tournament games since the last season reset)

Run it before and after changing WEIGHTS, the engine or the data. It reads files only.

Two numbers per check:
  accuracy  how often the side the draft matchup calls stronger won. Compare it with "always blue":
            a verdict that can't beat that has shown no skill.
  AUC       take one game blue won and one it lost: how often is blue's lead bigger in the one it won?
            0.5 = coin flip, 1.0 = perfect. It uses every game, including the "even" ones.
"+-" is the 95% margin of error. A change smaller than that may be luck.

Duos and presence are learned from pro games, so scoring them on those same games would be
cheating. They learn from the older half of the games and are tested on the newer half.

Limits: team strength is ignored, hero stats come from today's heroes.json (newer than most of the
games), and it judges finished drafts, not single suggestions (the pick order isn't in our data).
"""
import argparse
import json
import math
from datetime import datetime

from backend.engine.comps import shares, wheel
from backend.engine.data import PRO_SOURCES, GameData, build_game_data, load_game_data
from backend.engine.formats import FORMATS
from backend.engine.matchup import EVEN_MARGIN, _side_score
from scraper.paths import HEROES

SOURCE_FORMAT = {"mpl": "mpl", "season": "ranked_stack"}  # whose data and min_synergy_games apply


def game_date(game: dict) -> datetime:
    """The day a game was played. The wiki writes 'August 21,2026' and 'Sep 11, 2026' too."""
    month, day, year = game["date"].split(" - ")[0].replace(",", " ").split()
    return datetime.strptime(f"{month[:3]} {day} {year}", "%b %d %Y")


def auc(leads: list[float], blue_won: list[bool]) -> tuple[float, float]:
    """(AUC, 95% margin of error) of blue's leads. Ties count as half."""
    won = [x for x, w in zip(leads, blue_won) if w]
    lost = [x for x, w in zip(leads, blue_won) if not w]
    if not won or not lost:
        raise ValueError("AUC needs games won by both sides")
    pairs = len(won) * len(lost)
    value = sum((a > b) + 0.5 * (a == b) for a in won for b in lost) / pairs
    return value, 1.96 * math.sqrt((len(won) + len(lost) + 1) / (12 * pairs))


def rate(hits: list[bool]) -> tuple[float, float]:
    """(share of True, 95% margin of error)."""
    p = sum(hits) / len(hits)
    return p, 1.96 * math.sqrt(p * (1 - p) / len(hits))


def factor_leads(game: dict, data: GameData) -> dict[str, float]:
    """Blue's score minus red's in the draft matchup: per factor, and in total."""
    blue, red = game["blue"]["picks"], game["red"]["picks"]
    b, r = _side_score(blue, red, data), _side_score(red, blue, data)
    leads = {k: b["factors"].get(k, 0) - r["factors"].get(k, 0) for k in ("counters", "meta", "lane")}
    leads["total"] = round(b["score"] - r["score"], 2)
    return leads


def pro_leads(game: dict, data: GameData, min_games: int) -> dict[str, float]:
    """Blue's lead in what `data` learned from pro games: duo records and presence."""
    def duos(team):
        seen = [data.duo(a, b) for i, a in enumerate(team) for b in team[i + 1:]]
        return sum(100 * wins / games - 50 for games, wins in seen if games >= min_games)

    def presence(team):
        return sum(data.presence(h) for h in team)
    blue, red = game["blue"]["picks"], game["red"]["picks"]
    return {"duos": duos(blue) - duos(red), "presence": presence(blue) - presence(red)}


def comp_lead(game: dict, data: GameData) -> float:
    """Blue's comp advantage on the wheel (comps.py), -2 to +2."""
    blue, red = (shares(data.tags(game[s]["picks"]), data.typical_fit) for s in ("blue", "red"))
    return wheel(blue, red)


def verdict_hits(leads: list[float], blue_won: list[bool]) -> list[bool]:
    """For each game with a clear favourite (not "even"): did the favourite win?"""
    return [(x > 0) == w for x, w in zip(leads, blue_won) if abs(x) >= EVEN_MARGIN]


def print_auc(name: str, leads: list[float], blue_won: list[bool]):
    value, err = auc(leads, blue_won)
    print(f"  {name:<9} AUC {value:.3f} +-{err:.3f}{'' if abs(value - 0.5) > err else '   (no clear signal)'}")


def main():
    parser = argparse.ArgumentParser(description="Check the engine against real pro games.")
    parser.add_argument("--source", choices=PRO_SOURCES, default="mpl")
    source = parser.parse_args().source

    games = json.loads(PRO_SOURCES[source].read_text(encoding="utf-8"))["games"]
    games.sort(key=game_date)
    blue_won = [g["winner"] == "blue" for g in games]
    data = load_game_data(FORMATS[SOURCE_FORMAT[source]].pro_data)
    leads = [factor_leads(g, data) for g in games]
    totals = [x["total"] for x in leads]

    print(f"{len(games)} games ({source})\n\nDraft matchup verdict")
    hits = verdict_hits(totals, blue_won)
    judged = [w for x, w in zip(totals, blue_won) if abs(x) >= EVEN_MARGIN]
    for name, results in (("engine's favourite won", hits), ("always blue, same games", judged),
                          ("always blue, all games", blue_won)):
        p, err = rate(results)
        print(f"  {name:<24} {sum(results)}/{len(results)} = {p:.1%} +-{err:.1%}")

    print("\nEach part of the matchup score")
    for name in ("counters", "meta", "lane", "total"):
        print_auc(name, [x[name] for x in leads], blue_won)

    print("\nTeam comps (not part of the matchup score)")
    print_auc("wheel", [comp_lead(g, data) for g in games], blue_won)

    half = len(games) // 2
    heroes = json.loads(HEROES.read_text(encoding="utf-8"))
    learned = build_game_data(heroes, {"games": games[:half]})
    min_games = FORMATS[SOURCE_FORMAT[source]].min_synergy_games
    tests = [pro_leads(g, learned, min_games) for g in games[half:]]
    print(f"\nPro stats: learned from the older {half} games, tested on the newer {len(tests)}")
    for name in ("duos", "presence"):
        print_auc(name, [x[name] for x in tests], blue_won[half:])


if __name__ == "__main__":
    main()
