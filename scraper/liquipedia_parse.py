"""Parse downloaded Liquipedia wikitext (data/raw/liquipedia/) into data/pro_matches.json.

A played game in the wikitext looks like:

    |map1={{Map|vod=...
        |team1side=blue |team2side=red |length=24:23 |winner=2 |mapmode=rw
        |t1h1=cici |t1h2=nolan ... |t1h5=kalea          <- team 1 picks
        |t2h1=alice ...                                 <- team 2 picks
        |t1b1=fanny ...                                 <- team 1 bans
        |t2b1=freya ...                                 <- team 2 bans
    }}

Hero values can contain spaces/dots ("yi sun shin", "x.borg") or be short aliases
("yss", "bene"); Liquipedia's own Module:HeroNames table maps aliases to display names,
and normalize_name() maps those to our slugs.

Note: the hN/bN numbering is not guaranteed to be draft order.

Run from the repo root:  python -m scraper.liquipedia_parse   (--season: data/season_matches.json)
"""
import argparse
import json
import re
from datetime import datetime

from scraper.liquipedia import PAGES, RANKED_SEASON, SEASON, SEASON_FROM, SEASON_PAGES
from scraper.names import normalize_name
from scraper.paths import HEROES, LIQUIPEDIA_RAW_DIR, PRO_MATCHES, SEASON_MATCHES

MAP_RE = re.compile(r"\|map\d+=\{\{Map\|(.*?)\n\s*\}\}", re.DOTALL)
FIELD_RE = re.compile(r"\|(\w+)=([^|\n]*)")


class ParseError(ValueError):
    pass


def parse_alias_table(lua: str) -> dict[str, str]:
    """Module:HeroNames is a Lua table of  ['alias'] = 'Display Name',  lines."""
    return {normalize_name(k): v for k, v in re.findall(r"\['([^']+)'\]\s*=\s*'([^']+)'", lua)}


def make_resolver(aliases: dict[str, str], hero_slugs_by_key: dict[str, str]):
    """Return a function: raw wiki hero value -> our slug (raises if unknown)."""
    def resolve(value: str) -> str:
        key = normalize_name(value)
        if key in hero_slugs_by_key:
            return hero_slugs_by_key[key]
        if key in aliases and normalize_name(aliases[key]) in hero_slugs_by_key:
            return hero_slugs_by_key[normalize_name(aliases[key])]
        raise ParseError(f"unknown hero {value!r}")
    return resolve


def parse_wikitext(wikitext: str, region: str, resolve) -> list[dict]:
    games = []
    for m in MAP_RE.finditer(wikitext):
        fields = {k: v.strip() for k, v in FIELD_RE.findall(m.group(1))}
        if fields.get("finished") == "skip" or not fields.get("winner"):
            continue  # best-of series ended before this map, or it isn't played yet

        # The match date is the closest |date= above this map.
        dates = re.findall(r"\|date=([^{|\n]+)", wikitext[: m.start()])
        sides = {"1": fields["team1side"].lower(), "2": fields["team2side"].lower()}  # MY writes "Blue"
        if set(sides.values()) != {"blue", "red"}:
            raise ParseError(f"{region}: bad sides {sides}")

        game = {"region": region, "date": dates[-1].strip() if dates else None,
                "length": fields.get("length"), "winner": sides[fields["winner"]]}
        for team, side in sides.items():
            picks = [resolve(fields[f"t{team}h{i}"]) for i in range(1, 6)]
            bans = [resolve(fields[f"t{team}b{i}"]) for i in range(1, 6) if fields.get(f"t{team}b{i}")]
            game[side] = {"picks": picks, "bans": bans}
        _drop_repeated_bans(game)
        games.append(game)
    return games


def iso_date(text: str) -> str:
    """'December 17, 2026 - 13:10' or 'Sep 5 ,2026' -> '2026-12-17' (the wiki's spacing varies)."""
    m = re.match(r"\s*([A-Za-z]{3})[a-z]*\.?\s+(\d+)\s*,\s*(\d{4})", text or "")
    if not m:
        raise ParseError(f"can't read date {text!r}")
    return datetime.strptime(" ".join(m.groups()), "%b %d %Y").strftime("%Y-%m-%d")


def _drop_repeated_bans(game: dict) -> None:
    """A hero can only be taken once per game, but the wiki has typos (one team listing the
    same ban twice, or both teams banning one hero). Picks are trusted; a ban that repeats a
    hero already seen in this game is dropped (blue's bans are checked first), with a warning."""
    seen = set(game["blue"]["picks"] + game["red"]["picks"])
    for side in ("blue", "red"):
        kept = []
        for hero in game[side]["bans"]:
            if hero in seen:
                print(f"[!] {game['region']} {game['date']}: dropped repeated ban {hero!r} ({side})")
            else:
                seen.add(hero)
                kept.append(hero)
        game[side]["bans"] = kept


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--season", action="store_true", help="current-season tournaments -> season_matches.json")
    season = parser.parse_args().season
    aliases = parse_alias_table((LIQUIPEDIA_RAW_DIR / "hero_names.txt").read_text(encoding="utf-8"))
    with open(HEROES, encoding="utf-8") as f:
        heroes = json.load(f)["heroes"]
    by_key = {normalize_name(h["name"]): h["slug"] for h in heroes}
    resolve = make_resolver(aliases, by_key)

    games = []
    for name, region, page, _ in (SEASON_PAGES if season else PAGES):
        wikitext = (LIQUIPEDIA_RAW_DIR / f"{name}.txt").read_text(encoding="utf-8")
        page_games = parse_wikitext(wikitext, region, resolve)
        if season:
            page_games = [g for g in page_games if iso_date(g["date"]) >= SEASON_FROM]
        print(f"[+] {page}: {len(page_games)} games")
        games += page_games

    out = {
        "source": f"Liquipedia (CC-BY-SA 3.0): MPL ID/PH/MY Season {SEASON} regular season + playoffs",
        "note": "pick/ban lists are per team; their order is not guaranteed to be draft order",
        "picks_in_lane_order": True,  # EXP, Jungle, Mid, Gold, Roam; the engine reads lanes from it
        "games": games,
    }
    if season:
        out = {
            "source": f"Liquipedia (CC-BY-SA 3.0): tier 1-3 tournament games since {SEASON_FROM} (ranked season {RANKED_SEASON})",
            "label": f"S{RANKED_SEASON} pro",  # how evidence names these games, instead of "MPL"
            "note": out["note"],
            "picks_in_lane_order": True,
            "games": games,
        }
    path = SEASON_MATCHES if season else PRO_MATCHES
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
        f.write("\n")
    print(f"[+] {len(games)} games -> {path}")


if __name__ == "__main__":
    main()
