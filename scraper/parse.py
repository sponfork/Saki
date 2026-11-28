"""Parse raw mlbbhub counter pages (data/raw/mlbb_raw_stats.json) into data/heroes.json.

Each page's text is the browser's rendering of mlbbhub.com/counter/<slug>. The parts we use:

    SILVANNA COUNTER PICKS IN MOBILE LEGENDS
    Imperial Knightess          <- title
    Fighter                     <- role (1 or 2 lines)
    51.3% WR                    <- overall win rate
    ...
    PROVEN COUNTERS             <- heroes that beat this one
    RANKED DATA
    17                          <- how many the site says it measured
    ...
    1                           <- rank
    Khufra                      <- hero name, always on its own line
                                <- blank, blurb, blank
    win rate edge of 3.4 percentage points
    ...
    HEROES SILVANNA IS STRONG AGAINST   <- heroes this one beats (same entry format)

Skipped on purpose: "KIT MATCHUPS" (the site says these are not measured) and the
per-role/per-lane sections (they repeat entries from PROVEN COUNTERS).

Run from the repo root:  python -m scraper.parse
"""
import json
import re

from scraper.names import normalize_name, slugify
from scraper.paths import HEROES, MLBBHUB_RAW

EDGE_RE = re.compile(r"^win rate edge of (-?[\d.]+) percentage points$")
SECTION_ENDS = ("KIT MATCHUPS", "HEROES ", "COUNTERS FOR ", "GAME PHASE ANALYSIS", "FREQUENTLY ASKED")


class ParseError(ValueError):
    pass


def _section(text: str, start_marker: str) -> str:
    """Return the text from start_marker up to the next known section header."""
    start = text.find(start_marker)
    if start == -1:
        raise ParseError(f"section not found: {start_marker!r}")
    body_start = start + len(start_marker)
    ends = [i for m in SECTION_ENDS if (i := text.find("\n" + m, body_start)) != -1]
    return text[body_start : min(ends) if ends else len(text)]


def parse_ranked_list(section: str) -> tuple[int, list[dict]]:
    """Parse a 'RANKED DATA' list. Returns (count the site states, entries in page order)."""
    m = re.search(r"RANKED DATA\n(\d+)\n", section)
    if not m:
        raise ParseError("no 'RANKED DATA' count")
    stated = int(m.group(1))

    lines = section[m.end():].split("\n")
    entries = []
    i = 0
    while i < len(lines):
        # An entry starts with a rank number followed by a non-empty name line.
        if lines[i].isdigit() and i + 1 < len(lines) and lines[i + 1].strip():
            name = lines[i + 1].strip()
            # Walk forward to this entry's edge line; stop if the next entry starts first.
            j = i + 2
            while j < len(lines) and not EDGE_RE.match(lines[j]):
                if lines[j].isdigit():
                    raise ParseError(f"entry {name!r} has no edge line")
                j += 1
            if j == len(lines):
                raise ParseError(f"entry {name!r} has no edge line")
            entries.append({"name": name, "edge_pp": float(EDGE_RE.match(lines[j]).group(1))})
            i = j + 1
        else:
            i += 1
    return stated, entries


def parse_page(slug: str, text: str) -> dict:
    """Parse one hero's page into a dict. Matchup entries still hold display names."""
    # Display name with real capitalisation, e.g. "Yi Sun-shin", "X.Borg".
    m = re.search(r"Who counters (.+?) in Mobile Legends\?", text)
    if not m:
        raise ParseError(f"{slug}: display name not found")
    name = m.group(1)

    # Title, 1-2 role lines, then "NN.N% WR".
    m = re.search(r"COUNTER PICKS IN MOBILE LEGENDS\n(.+)\n((?:.+\n){1,2}?)([\d.]+)% WR\n", text)
    if not m:
        raise ParseError(f"{slug}: hero info block not found")
    title, roles, win_rate = m.group(1), m.group(2).split(), float(m.group(3))

    lanes_found = set(re.findall(r"'s lane \(([^)]+)\)", text))
    if len(lanes_found) != 1:
        raise ParseError(f"{slug}: expected one lane statement, found {lanes_found}")
    lanes = [lane.strip() for lane in lanes_found.pop().split("/")]

    # Game phases: each of EARLY/MID/LATE is followed by its range line, then e.g. "Silvanna peaks here".
    phases = {}
    for phase, verdict in re.findall(r"(EARLY|MID|LATE)\s+GAME\n[^\n]+\n\n([^\n]+)", text, re.IGNORECASE):
        phases[phase.lower()] = verdict
    # Use search, not endswith: ad text is sometimes glued on ("Kagura peaks hereTry Action Games").
    peak = next((p for p, v in phases.items() if re.search(r"\speaks here", v)), None)
    weak = next((p for p, v in phases.items() if re.search(r"\sdips here", v)), None)
    if len(phases) != 3:
        raise ParseError(f"{slug}: expected 3 game phases, found {list(phases)}")

    updated = re.search(r"Counter data updated\n(.+)\n", text)

    counters_stated, countered_by = parse_ranked_list(_section(text, "PROVEN COUNTERS"))
    strong_stated, strong_against = parse_ranked_list(_section(text, " IS STRONG AGAINST"))
    for label, stated, got in (("countered_by", counters_stated, countered_by),
                               ("strong_against", strong_stated, strong_against)):
        if stated != len(got):
            raise ParseError(f"{slug}: {label} site says {stated}, parsed {len(got)}")

    return {
        "slug": slug,
        "name": name,
        "title": title,
        "roles": roles,
        "lanes": lanes,
        "win_rate": win_rate,
        "peak_phase": peak,
        "weak_phase": weak,
        "data_updated": updated.group(1) if updated else None,
        "countered_by": countered_by,
        "strong_against": strong_against,
    }


def build_heroes(raw_pages: list[dict]) -> dict:
    """Parse all pages and replace display names in matchups with slugs."""
    heroes = [parse_page(p["hero"], p["raw_text"]) for p in raw_pages]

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
