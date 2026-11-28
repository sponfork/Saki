"""Download official hero portraits from Moonton's hero list into frontend/public/portraits/.

Source: the hero list behind https://www.mobilelegends.com/en/hero (Moonton's own API and
image CDN). Art © Moonton. The files are NOT committed (gitignored); the Docker build runs
this script. If it fails, the site still works and shows initials instead of portraits.

Run from the repo root:  python -m scraper.portraits          (skips files you already have)
                         python -m scraper.portraits --force  (re-download all, e.g. after a patch)
"""
import argparse
import json
import sys
import time
from pathlib import Path

import requests

from scraper.names import normalize_name
from scraper.paths import HEROES, ROOT

HERO_LIST_URL = "https://api.gms.moontontech.com/api/gms/source/2669606/2756564"
USER_AGENT = "SakiDraftCoach/1.0 (https://github.com/sponfork/Saki)"
PORTRAITS_DIR = ROOT / "frontend" / "public" / "portraits"
DELAY_SECONDS = 1.0


def fetch_official_heroes() -> list[dict]:
    """Returns [{"name": ..., "image": url}] for every hero in the official list."""
    body = {"pageSize": 200, "pageIndex": 1, "filters": [],
            "sorts": [{"data": {"field": "hero_id", "order": "desc"}, "type": "sequence"}], "object": []}
    res = requests.post(HERO_LIST_URL, json=body, headers={"User-Agent": USER_AGENT}, timeout=30)
    res.raise_for_status()
    data = res.json()["data"]
    out = []
    for rec in data["records"]:
        d = rec["data"]
        out.append({"name": d["hero"]["data"]["name"], "image": d.get("head_big") or d.get("head")})
    if len(out) < data["total"]:
        raise RuntimeError(f"got {len(out)} of {data['total']} heroes; raise pageSize")
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="re-download portraits that already exist")
    parser.add_argument("--out", type=Path, default=PORTRAITS_DIR, help="folder to save into (Docker uses frontend/dist/portraits)")
    args = parser.parse_args()
    out_dir = args.out

    with open(HEROES, encoding="utf-8") as f:
        our_slugs = {normalize_name(h["name"]): h["slug"] for h in json.load(f)["heroes"]}

    official = fetch_official_heroes()
    print(f"[+] Official list: {len(official)} heroes")
    out_dir.mkdir(parents=True, exist_ok=True)

    unmatched, saved, skipped = [], 0, 0
    for hero in official:
        slug = our_slugs.get(normalize_name(hero["name"]))
        if slug is None or not hero["image"]:
            unmatched.append(hero["name"])
            continue
        path = out_dir / f"{slug}.jpg"
        if path.exists() and not args.force:
            skipped += 1
            continue
        img = requests.get(hero["image"], headers={"User-Agent": USER_AGENT}, timeout=30)
        img.raise_for_status()
        # Check the file's own signature: some older images are served with no Content-Type.
        if not img.content.startswith(b"\xff\xd8\xff"):
            print(f"[!] {hero['name']}: not a JPEG ({img.headers.get('content-type')!r}, {len(img.content)} bytes)")
            continue
        path.write_bytes(img.content)
        saved += 1
        time.sleep(DELAY_SECONDS)

    missing = sorted(set(our_slugs.values()) - {p.stem for p in out_dir.glob("*.jpg")})
    print(f"[+] Saved {saved}, already had {skipped} -> {out_dir}")
    if unmatched:
        print(f"[!] Official heroes not in our data: {', '.join(unmatched)}")
    if missing:
        print(f"[!] Our heroes without a portrait: {', '.join(missing)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
