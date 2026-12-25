"""Shared file locations, resolved from the repo root so scripts work from any directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"  # gitignored: large scrape dumps

MLBBHUB_RAW = RAW_DIR / "mlbb_raw_stats.json"
HEROES = DATA_DIR / "heroes.json"
PRO_MATCHES = DATA_DIR / "pro_matches.json"
SEASON_MATCHES = DATA_DIR / "season_matches.json"  # tournament games since the last season reset
SEASON_RATES = DATA_DIR / "season_win_rates.json"  # ranked win rates since that reset
HERO_TAGS = DATA_DIR / "hero_tags.json"  # what each hero does (initiator, burst, ...), kept by hand
LANE_OVERRIDES = ROOT / "scraper" / "lane_overrides.json"  # hand-kept, for pages that name no lane
LIQUIPEDIA_RAW_DIR = RAW_DIR / "liquipedia"
