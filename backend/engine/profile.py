"""Everything we know about one hero, for its hero page. Pure: slug + data in, dict out.

Only facts from the data files: ranked counter edges (mlbbhub) and MPL games (Liquipedia).
"Synergy" is MPL duos: heroes picked on the same team as this one, with games and wins.
Pro samples are small, so each duo carries its game count and the UI shows it.
"""
from backend.engine.data import GameData

MIN_DUO_GAMES = 2   # one shared game says nothing; need at least two
MAX_LIST = 10      # each list shows the top 10; the UI says so


def hero_profile(slug: str, data: GameData) -> dict:
    hero = data.heroes[slug]
    strong = sorted(((b, x) for (a, b), x in data.beats.items() if a == slug and b in data.heroes),
                    key=lambda t: (-t[1], t[0]))
    weak = sorted(((a, x) for (a, b), x in data.beats.items() if b == slug and a in data.heroes),
                  key=lambda t: (-t[1], t[0]))

    duos = []
    for (a, b), (games, wins) in data.duos.items():
        if slug in (a, b) and games >= MIN_DUO_GAMES:
            partner = b if a == slug else a
            if partner in data.heroes:
                duos.append({"slug": partner, "name": data.heroes[partner].name, "games": games, "wins": wins})
    duos.sort(key=lambda d: (-d["games"], -d["wins"], d["slug"]))

    pro = data.pro.get(slug)
    return {
        "slug": hero.slug, "name": hero.name, "title": hero.title,
        "roles": list(hero.roles), "lanes": list(hero.lanes), "win_rate": hero.win_rate,
        "strong_against": [{"slug": s, "name": data.heroes[s].name, "edge_pp": x} for s, x in strong[:MAX_LIST]],
        "countered_by": [{"slug": s, "name": data.heroes[s].name, "edge_pp": x} for s, x in weak[:MAX_LIST]],
        "pro": {"games": data.pro_games, "picks": pro.picks if pro else 0,
                "bans": pro.bans if pro else 0, "wins": pro.wins if pro else 0},
        "duos": duos[:MAX_LIST],
    }
