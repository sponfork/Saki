"""Scrape mlbbhub.com counter pages into data/raw/mlbb_raw_stats.json.

The hero list comes from the site's sitemap (the /counter index page does not link
every hero). Pages are rendered with Playwright because the content is built by JavaScript.

Run from the repo root:
    python -m scraper.mlbbhub          # scrape only heroes missing from the raw file
    python -m scraper.mlbbhub --all    # re-scrape everything (do this after a game patch)
Then re-run:  python -m scraper.parse
"""
import argparse
import json
import re
import time

import requests
from playwright.sync_api import sync_playwright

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


def scrape(slugs: list[str]) -> list[dict]:
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        for idx, slug in enumerate(slugs, 1):
            url = f"{BASE_URL}/{slug}"
            print(f"[{idx}/{len(slugs)}] {url}")
            try:
                page.goto(url, wait_until="networkidle", timeout=30000)
                page.wait_for_selector("text=PROVEN COUNTERS", timeout=10000)
                results.append({"hero": slug, "raw_text": page.locator("body").inner_text()})
            except Exception as e:
                print(f"[!] Failed {slug}: {e}")
            time.sleep(DELAY_SECONDS)
        browser.close()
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
        json.dump([existing[s] for s in sorted(existing)], f, indent=4)
    missing = sorted(set(all_slugs) - set(existing))
    print(f"[+] Saved {len(existing)} heroes to {MLBBHUB_RAW}")
    if missing:
        print(f"[!] Still missing: {', '.join(missing)} (re-run to retry)")


if __name__ == "__main__":
    main()
