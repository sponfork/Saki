"""Download MPL playoff wikitext + Liquipedia's hero alias table into data/raw/liquipedia/.

Liquipedia content is CC-BY-SA 3.0; credit Liquipedia wherever pro data is shown.
Their API terms ask for an identifying User-Agent and at most one request every 2 seconds.

Run from the repo root:
    python -m scraper.liquipedia         # fetch
    python -m scraper.liquipedia_parse   # turn it into data/pro_matches.json
"""
import time

import requests

from scraper.paths import LIQUIPEDIA_RAW_DIR

USER_AGENT = "SakiDraftCoach/1.0 (https://github.com/sponfork/Saki)"
DELAY_SECONDS = 2.5
WIKI = "https://liquipedia.net/mobilelegends/index.php"

# region code -> wiki page. section=2 is the playoff bracket.
PAGES = {
    "ID": "MPL/Indonesia/Season_18/Playoffs",
    "PH": "MPL/Philippines/Season_18/Playoffs",
    "MY": "MPL/Malaysia/Season_18/Playoffs",
}
HERO_ALIASES_PAGE = "Module:HeroNames"  # Lua table: ['alias'] = 'Display Name'


def fetch_raw(title: str, section: int | None = None) -> str:
    params = {"title": title, "action": "raw"}
    if section is not None:
        params["section"] = section
    res = requests.get(WIKI, params=params, headers={"User-Agent": USER_AGENT}, timeout=30)
    res.raise_for_status()
    return res.text


def main():
    LIQUIPEDIA_RAW_DIR.mkdir(parents=True, exist_ok=True)
    jobs = [("hero_names", HERO_ALIASES_PAGE, None)] + [(region, page, 2) for region, page in PAGES.items()]
    for i, (name, title, section) in enumerate(jobs):
        if i:
            time.sleep(DELAY_SECONDS)
        print(f"[*] {title}")
        (LIQUIPEDIA_RAW_DIR / f"{name}.txt").write_text(fetch_raw(title, section), encoding="utf-8")
    print(f"[+] Saved {len(jobs)} files to {LIQUIPEDIA_RAW_DIR}")


if __name__ == "__main__":
    main()
