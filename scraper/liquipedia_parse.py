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

Run from the repo root:  python -m scraper.liquipedia_parse
"""
import json
import re

from scraper.liquipedia import PAGES, SEASON
from scraper.names import normalize_name
from scraper.paths import HEROES, LIQUIPEDIA_RAW_DIR, PRO_MATCHES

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
        if fields.get("finished") == "skip" or "winner" not in fields:
            continue  # best-of series ended before this map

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
    aliases = parse_alias_table((LIQUIPEDIA_RAW_DIR / "hero_names.txt").read_text(encoding="utf-8"))
    with open(HEROES, encoding="utf-8") as f:
        heroes = json.load(f)["heroes"]
    by_key = {normalize_name(h["name"]): h["slug"] for h in heroes}
    resolve = make_resolver(aliases, by_key)

    games = []
    for name, region, page, _ in PAGES:
        wikitext = (LIQUIPEDIA_RAW_DIR / f"{name}.txt").read_text(encoding="utf-8")
        page_games = parse_wikitext(wikitext, region, resolve)
        print(f"[+] {page}: {len(page_games)} games")
        games += page_games

    out = {
        "source": f"Liquipedia (CC-BY-SA 3.0): MPL ID/PH/MY Season {SEASON} regular season + playoffs",
        "note": "pick/ban lists are per team; their order is not guaranteed to be draft order",
        "games": games,
    }
    with open(PRO_MATCHES, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
        f.write("\n")
    print(f"[+] {len(games)} games -> {PRO_MATCHES}")


if __name__ == "__main__":
    main()
