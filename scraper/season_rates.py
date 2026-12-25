"""Current-season ranked win rates -> data/season_win_rates.json (used by 5-stack only).

mlbbhub.com/statistics shows every hero's win rate over the last 7 days, all ranks, and embeds
the table as JSON in the page. The window must start after the ranked season reset, otherwise
old-season games would leak in, so this refuses to write a file that reaches back too far.

Run from the repo root:  python -m scraper.season_rates
"""
import json
import re
from datetime import date, timedelta

import requests

from scraper.liquipedia import RANKED_SEASON, SEASON_FROM
from scraper.paths import HEROES, SEASON_RATES

URL = "https://mlbbhub.com/statistics"
WINDOW_DAYS = 7


class ParseError(ValueError):
    pass


def parse_rates(page: str) -> dict[str, float]:
    """The page's hero table as {slug: win rate %}. Fails if the page isn't what we expect."""
    if not re.search(rf"Season (<!-- -->)?{RANKED_SEASON}\b", page):
        raise ParseError(f"the page doesn't say Season {RANKED_SEASON}")
    if f"Last {WINDOW_DAYS} Days" not in page:
        raise ParseError(f"the page doesn't say Last {WINDOW_DAYS} Days")
    # Next.js ships the table inside a JavaScript string, so its quotes are escaped: {\"heroes\":[...
    start = page.find(r'{\"heroes\":[{\"slug\"')
    if start == -1:
        raise ParseError("hero table not found; has the site layout changed?")
    escaped = page[start : page.index("</script>", start)]
    text = json.loads('"' + escaped[: escaped.rindex('"')] + '"')
    heroes = json.JSONDecoder().raw_decode(text)[0]["heroes"]
    return {h["slug"]: round(h["winRate"], 1) for h in heroes}


def window_start(today: date) -> str:
    """First day of the window, or an error if it reaches back before the season reset."""
    start = (today - timedelta(days=WINDOW_DAYS)).isoformat()
    if start < SEASON_FROM:
        raise ParseError(f"the last {WINDOW_DAYS} days start on {start}, before the season's first full day {SEASON_FROM}")
    return start


def main():
    today = date.today()
    start = window_start(today)
    res = requests.get(URL, timeout=30)
    res.raise_for_status()
    rates = parse_rates(res.text)
    known = {h["slug"] for h in json.loads(HEROES.read_text(encoding="utf-8"))["heroes"]}
    if missing := known - rates.keys():
        raise ParseError(f"no win rate for {sorted(missing)}")
    if new := rates.keys() - known:
        print(f"[!] Heroes we have no page for yet (skipped): {', '.join(sorted(new))}")
    out = {
        "source": f"{URL} (all ranks, last {WINDOW_DAYS} days)",
        "season": RANKED_SEASON, "from": start, "to": today.isoformat(),
        "win_rates": {s: rates[s] for s in sorted(known)},
    }
    SEASON_RATES.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"[+] {len(known)} win rates, {start} to {today} -> {SEASON_RATES}")


if __name__ == "__main__":
    main()
