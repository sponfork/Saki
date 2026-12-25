"""Scrape mlbbhub.com counter pages into data/raw/mlbbhub_pages.json.

The hero list comes from the site's sitemap (the /counter index page does not link every hero).
The site is a Next.js app: each page carries its data as JSON inside "self.__next_f.push" script
tags (the "flight" data), so a plain download is enough and no browser is needed. We keep that and
the visible text; scraper/parse.py reads both.

Run from the repo root:
    python -m scraper.mlbbhub          # scrape only heroes missing from the raw file
    python -m scraper.mlbbhub --all    # re-scrape everything (after a game patch or a new hero)
Then re-run:  python -m scraper.parse
"""
import argparse
import html
import json
import re
import time

import requests

from scraper.paths import MLBBHUB_RAW

BASE_URL = "https://mlbbhub.com/counter"
SITEMAP_URL = "https://mlbbhub.com/sitemap.xml"
DELAY_SECONDS = 1.0  # be polite: one page per second


def get_all_hero_slugs() -> list[str]:
    """Read every /counter/<slug> URL from the sitemap."""
    res = requests.get(SITEMAP_URL, timeout=30)
    res.raise_for_status()
    slugs = set(re.findall(r"<loc>https://mlbbhub\.com/counter/([a-z0-9-]+)/?</loc>", res.text))
    if not slugs:
        raise RuntimeError("No /counter/ URLs found in sitemap; has the site layout changed?")
    return sorted(slugs)


def load_existing() -> dict[str, dict]:
    if not MLBBHUB_RAW.exists():
        return {}
    with open(MLBBHUB_RAW, encoding="utf-8") as f:
        return {item["hero"]: item for item in json.load(f)}


def split_page(page: str) -> tuple[str, str]:
    """(visible text on one line, flight data) of a page's HTML."""
    # Each push holds a piece of the data as a JavaScript string; decoded and joined they are the whole.
    pieces = re.findall(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', page)
    flight = "".join(json.loads(f'"{p}"') for p in pieces)
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", page, flags=re.DOTALL)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return re.sub(r"\s+", " ", text), flight


def scrape(slugs: list[str]) -> list[dict]:
    results = []
    for idx, slug in enumerate(slugs, 1):
        print(f"[{idx}/{len(slugs)}] {slug}", flush=True)
        try:
            res = requests.get(f"{BASE_URL}/{slug}", timeout=30)
            res.raise_for_status()
            text, flight = split_page(res.content.decode("utf-8"))
            results.append({"hero": slug, "text": text, "flight": flight})
        except (requests.RequestException, ValueError) as e:
            print(f"[!] Failed {slug}: {e}")
        time.sleep(DELAY_SECONDS)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--all", action="store_true", help="re-scrape every hero, not just missing ones")
    args = parser.parse_args()

    all_slugs = get_all_hero_slugs()
    existing = {} if args.all else load_existing()
    todo = [s for s in all_slugs if s not in existing]
    print(f"[+] Sitemap lists {len(all_slugs)} heroes; {len(existing)} already scraped; scraping {len(todo)}.")

    for item in scrape(todo):
        existing[item["hero"]] = item

    MLBBHUB_RAW.parent.mkdir(parents=True, exist_ok=True)
    with open(MLBBHUB_RAW, "w", encoding="utf-8") as f:
        json.dump([existing[s] for s in sorted(existing)], f)
    missing = sorted(set(all_slugs) - set(existing))
    print(f"[+] Saved {len(existing)} heroes to {MLBBHUB_RAW}")
    if missing:
        print(f"[!] Still missing: {', '.join(missing)} (re-run to retry)")


if __name__ == "__main__":
    main()
