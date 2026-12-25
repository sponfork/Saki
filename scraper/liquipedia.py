"""Download MPL regular season + playoff wikitext + Liquipedia's hero alias table into data/raw/liquipedia/.

Liquipedia content is CC-BY-SA 3.0; credit Liquipedia wherever pro data is shown.
Their API terms ask for an identifying User-Agent and at most one request every 2 seconds.

Run from the repo root:
    python -m scraper.liquipedia            # fetch MPL (add --season for current-season tournaments only)
    python -m scraper.liquipedia_parse      # turn it into data/pro_matches.json (--season: season_matches.json)
"""
import argparse
import time

import requests

from scraper.paths import LIQUIPEDIA_RAW_DIR

USER_AGENT = "SakiDraftCoach/1.0 (https://github.com/sponfork/Saki)"
DELAY_SECONDS = 2.5
WIKI = "https://liquipedia.net/mobilelegends/index.php"

# (raw file name, region, wiki page, section). Playoffs: section=2 is the bracket.
# Regular seasons keep every week's matches on the page itself, so they are fetched whole.
SEASON = 18
REGIONS = {"ID": "Indonesia", "PH": "Philippines", "MY": "Malaysia"}
PAGES = [(f"{code}_rs", code, f"MPL/{name}/Season_{SEASON}/Regular_Season", None) for code, name in REGIONS.items()] + \
        [(code, code, f"MPL/{name}/Season_{SEASON}/Playoffs", 2) for code, name in REGIONS.items()]
# Current ranked season, for the 5-Stack experiment: tier 1-3 tournaments with games after the reset.
# Season 43 and patch 2.2.38 went live during December 16, 2026, so counting starts on the 17th.
# Same tuple shape as PAGES, but the second field is the event. M8 pages fill up until January 23, 2027.
# EPL SEA is the level just below MPL. MDL Indonesia/Philippines belong here too once their next seasons start.
# Left out: tier 4-5 (small community cups).
RANKED_SEASON = 43
SEASON_FROM = "2026-12-17"
SEASON_PAGES = [
    ("s_m8_wildcard", "M8", "M8 World Championship/Wildcard", None),
    ("s_m8_swiss", "M8", "M8 World Championship/Swiss Stage", None),
    ("s_m8_knockout", "M8", "M8 World Championship/Knockout Stage", None),
    ("s_iesf_groups", "IESF", "IESF/World Esports Championship/2026/Group Stage", None),
    ("s_iesf_playoffs", "IESF", "IESF/World Esports Championship/2026/Playoffs", None),
    ("s_iesf_women", "IESF Women", "IESF/World Esports Championship/2026/Women", None),
    ("s_mlms_playoffs", "ML Masters", "ML Masters Series/Season 2/Playoffs", None),
    ("s_epl_sea_groups", "EPL SEA", "EPL/World Series/Southeast Asia/Season 1/Group Stage", None),
    ("s_epl_sea_playoffs", "EPL SEA", "EPL/World Series/Southeast Asia/Season 1/Playoffs", None),
]
HERO_ALIASES_PAGE = "Module:HeroNames"  # Lua table: ['alias'] = 'Display Name'


def fetch_raw(title: str, section: int | None = None) -> str:
    params = {"title": title, "action": "raw"}
    if section is not None:
        params["section"] = section
    res = requests.get(WIKI, params=params, headers={"User-Agent": USER_AGENT}, timeout=30)
    res.raise_for_status()
    return res.text


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--season", action="store_true", help="fetch SEASON_PAGES instead of the MPL pages")
    pages = SEASON_PAGES if parser.parse_args().season else PAGES
    LIQUIPEDIA_RAW_DIR.mkdir(parents=True, exist_ok=True)
    jobs = [("hero_names", HERO_ALIASES_PAGE, None)] + [(name, page, section) for name, _, page, section in pages]
    for i, (name, title, section) in enumerate(jobs):
        if i:
            time.sleep(DELAY_SECONDS)
        print(f"[*] {title}")
        (LIQUIPEDIA_RAW_DIR / f"{name}.txt").write_text(fetch_raw(title, section), encoding="utf-8")
    print(f"[+] Saved {len(jobs)} files to {LIQUIPEDIA_RAW_DIR}")


if __name__ == "__main__":
    main()
