"""Parse raw mlbbhub counter pages (data/raw/mlbbhub_pages.json) into data/heroes.json.

Each raw page has two parts (see scraper/mlbbhub.py):

  flight  the page's data. One object in it holds the matchup lists:
              {"heroName": "Dori", "real": [...], "estimated": [...], "beats": [...]}
          real       heroes with a measured win-rate edge against this one  -> countered_by
          beats      heroes this one has a measured edge against            -> strong_against
          estimated  "likely counters" without a measured edge: skipped on purpose
          Every entry also names that hero's own lanes.
  text    the visible text on one line. The parts we use:
              Dori Counter Picks in Mobile Legends Shepherd of Smiles Mage 47.3 % WR
              Updated December 25, 2026 ... Counters 31 Strong against 55
              Early Game 0-10 min Dori dips here Mid Game 10-16 min ... Late Game 16+ min ...

Run from the repo root:  python -m scraper.parse
"""
import json
import re
from functools import cache

from scraper.names import normalize_name, slugify
from scraper.paths import HEROES, LANE_OVERRIDES, MLBBHUB_RAW

ROLES = ("Fighter", "Mage", "Assassin", "Tank", "Marksman", "Support")
LANES = ("EXP", "Jungle", "Roam", "Mid", "Gold")


class ParseError(ValueError):
    pass


def parse_lists(slug: str, flight: str) -> dict:
    """The object with the matchup lists: {"heroName", "real", "estimated", "beats", ...}."""
    start = re.search(r'"heroName":"[^"]+","real":\[', flight)
    if not start:
        raise ParseError(f"{slug}: matchup lists not found; has the site layout changed?")
    decoder = json.JSONDecoder()
    # Read the fields one by one from here, since the object's opening brace is far away.
    out, pos = {}, start.start()
    while flight[pos] == '"':
        key, pos = decoder.raw_decode(flight, pos)
        out[key], pos = decoder.raw_decode(flight, pos + 1)  # + 1: the colon
        if flight[pos] != ",":
            break
        pos += 1
    if not {"heroName", "real", "estimated", "beats"} <= out.keys():
        raise ParseError(f"{slug}: expected real, estimated and beats lists, found {sorted(out)}")
    return out


def _edges(entries: list[dict], name_key: str) -> list[dict]:
    edges = [{"name": e[name_key], "edge_pp": round(e["advantagePp"], 1)} for e in entries]
    return sorted(edges, key=lambda e: -e["edge_pp"])  # the site lists "wins most" heroes first


@cache
def lane_overrides() -> dict[str, list[str]]:
    """Hand-kept lanes (scraper/lane_overrides.json) for heroes no page gives lanes for."""
    with open(LANE_OVERRIDES, encoding="utf-8") as f:
        return {k: v for k, v in json.load(f).items() if not k.startswith("_")}


def collect_lanes(pages: list[dict]) -> dict[str, list[str]]:
    """{normalized hero name: lanes}, from the entries about that hero on all the other pages."""
    lanes: dict[str, list[str]] = {}
    for p in pages:
        lists = parse_lists(p["hero"], p["flight"])
        for e in lists["real"] + lists["estimated"] + lists["beats"]:
            if not isinstance(e["lane"], list) or not e["lane"]:
                continue  # "$6a:props:..." points at a copy of the same list elsewhere on the page
            name = e.get("name") or e["heroName"]
            if lanes.setdefault(normalize_name(name), e["lane"]) != e["lane"]:
                raise ParseError(f"{p['hero']}: conflicting lanes for {name}: {e['lane']}")
    return lanes


def parse_page(slug: str, text: str, flight: str, lanes: dict[str, list[str]]) -> dict:
    """Parse one hero's page into a dict. Matchup entries still hold display names."""
    lists = parse_lists(slug, flight)
    name = lists["heroName"]

    role = "|".join(ROLES)
    m = re.search(rf"{re.escape(name)} Counter Picks in Mobile Legends (.{{1,60}}?) ((?:(?:{role}) ){{1,2}})([\d.]+) ?% WR", text)
    if not m:
        raise ParseError(f"{slug}: hero info block not found")
    title, roles, win_rate = m.group(1), m.group(2).split(), float(m.group(3))

    own_lanes = lanes.get(normalize_name(name)) or lane_overrides().get(slug)
    if not own_lanes or not set(own_lanes) <= set(LANES):
        raise ParseError(f"{slug}: no usable lanes ({own_lanes}); add it to scraper/lane_overrides.json")

    # Each phase is followed by its minutes, then e.g. "Dori peaks here".
    phases = re.search(r"Early Game 0-10 min (.+?) Mid Game 10-16 min (.+?) Late Game 16\+ min (.+?) (?:Compares|Shape)", text)
    if not phases:
        raise ParseError(f"{slug}: game phases not found")
    verdicts = dict(zip(("early", "mid", "late"), phases.groups()))
    peak = next((p for p, v in verdicts.items() if v.endswith("peaks here")), None)
    weak = next((p for p, v in verdicts.items() if v.endswith("dips here")), None)

    updated = re.search(r"Updated ([A-Z][a-z]+ \d+, \d{4})", text)

    # The page states its own totals; ours must match.
    stated = re.search(r"Counters (\d+) Strong against (\d+)", text)
    if not stated:
        raise ParseError(f"{slug}: stated counts not found")
    got = (len(lists["real"]) + len(lists["estimated"]), len(lists["beats"]))
    if (int(stated.group(1)), int(stated.group(2))) != got:
        raise ParseError(f"{slug}: site says {stated.groups()}, parsed {got}")

    return {
        "slug": slug,
        "name": name,
        "title": title,
        "roles": roles,
        "lanes": own_lanes,
        "win_rate": win_rate,
        "peak_phase": peak,
        "weak_phase": weak,
        "data_updated": updated.group(1) if updated else None,
        "countered_by": _edges(lists["real"], "name"),
        "strong_against": _edges(lists["beats"], "heroName"),
    }


def build_heroes(raw_pages: list[dict]) -> dict:
    """Parse all pages and replace display names in matchups with slugs."""
    lanes = collect_lanes(raw_pages)
    heroes = [parse_page(p["hero"], p["text"], p["flight"], lanes) for p in raw_pages]

    # Map every known spelling to its slug.
    by_key = {}
    for h in heroes:
        by_key[normalize_name(h["name"])] = h["slug"]
        by_key[normalize_name(h["slug"])] = h["slug"]

    # Heroes that show up in matchups but have no page of their own.
    no_page = {}
    for h in heroes:
        for field in ("countered_by", "strong_against"):
            resolved = []
            for e in h[field]:
                slug = by_key.get(normalize_name(e["name"]))
                if slug is None:
                    slug = slugify(e["name"])
                    no_page[slug] = e["name"]
                resolved.append({"slug": slug, "edge_pp": e["edge_pp"]})
            h[field] = resolved

    heroes.sort(key=lambda h: h["slug"])
    return {
        "source": "https://mlbbhub.com/counter (ranked-match counter data)",
        "edge_unit": "win-rate percentage points gained in the matchup",
        "heroes": heroes,
        "heroes_without_page": [{"slug": s, "name": n} for s, n in sorted(no_page.items())],
    }


def main():
    with open(MLBBHUB_RAW, encoding="utf-8") as f:
        raw_pages = json.load(f)
    data = build_heroes(raw_pages)
    with open(HEROES, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")

    n_counters = sum(len(h["countered_by"]) for h in data["heroes"])
    n_strong = sum(len(h["strong_against"]) for h in data["heroes"])
    print(f"[+] {len(data['heroes'])} heroes, {n_counters} counter edges, {n_strong} strong-against edges -> {HEROES}")
    if data["heroes_without_page"]:
        names = ", ".join(h["name"] for h in data["heroes_without_page"])
        print(f"[!] Referenced but no page scraped: {names}")


if __name__ == "__main__":
    main()
