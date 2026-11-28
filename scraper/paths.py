"""Shared file locations, resolved from the repo root so scripts work from any directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"  # gitignored: large scrape dumps

MLBBHUB_RAW = RAW_DIR / "mlbb_raw_stats.json"
HEROES_CLEAN = DATA_DIR / "mlbb_heroes_clean.json"
PRO_MATCHES = DATA_DIR / "pro_matches.json"
