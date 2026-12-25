"""Draft formats, loaded from formats.json (turn orders are data, not code)."""
import json
from dataclasses import dataclass
from pathlib import Path

SIDES = ("blue", "red")
ACTIONS = ("ban", "pick")


@dataclass(frozen=True)
class Step:
    side: str    # "blue" or "red"
    action: str  # "ban" or "pick"
    simultaneous: bool = False  # ranked bans: chosen blind, revealed together


@dataclass(frozen=True)
class DraftFormat:
    id: str
    name: str
    short: str  # button label in the UI, e.g. "TOURNAMENT"
    description: str
    steps: tuple[Step, ...]
    # Multiplier on pro (MPL) pick/ban presence in scoring. Our pro data is all MPL,
    # so it fits the tournament format well and ranked games much less.
    pro_weight: float = 1.0
    # Weight for the enemy side when the two sides draft differently (a pro 5-stack in
    # ranked plays the MPL meta, a random ranked team doesn't). Missing in formats.json
    # means "same as pro_weight".
    enemy_pro_weight: float = 1.0
    # Multiplier on MPL duo synergy for picks. Separate from pro_weight so a format can value
    # duos without also boosting pro-meta heroes. Missing means "same as pro_weight".
    synergy_weight: float = 1.0
    # A pro duo needs this many games together before it counts as synergy. Below it, one or two
    # results swing the win rate too far.
    min_synergy_games: int = 10
    # Multiplier on the team comp factors (comps.py). Strangers in ranked coordinate less, so a
    # comp is worth less there.
    comp_weight: float = 1.0
    # Multiplier on the penalty for picking a hero pros don't use. 0 = no penalty (solo ranked).
    untested_weight: float = 0.0
    # Same for bans: would the ENEMY pick such a hero? Missing means "same as untested_weight".
    enemy_untested_weight: float = 0.0
    # Picks + bans in pro games from which a hero counts as tested. Lower for a small sample.
    untested_below: int = 10
    # Which pro games to learn from: a key of PRO_SOURCES in data.py.
    pro_data: str = "mpl"
    # Test mode: offered in the UI apart from the main formats and not counted on the homepage.
    test: bool = False


def _load() -> dict[str, DraftFormat]:
    raw = json.loads((Path(__file__).parent / "formats.json").read_text(encoding="utf-8"))
    formats = {}
    for fid, f in raw.items():
        steps = tuple(Step(s["side"], s["action"], s.get("simultaneous", False)) for s in f["steps"])
        for s in steps:
            if s.side not in SIDES or s.action not in ACTIONS:
                raise ValueError(f"format {fid}: bad step {s}")
        for side in SIDES:
            if sum(1 for s in steps if s.side == side and s.action == "pick") != 5:
                raise ValueError(f"format {fid}: {side} must pick exactly 5 heroes")
        if not f.get("short"):
            raise ValueError(f"format {fid}: needs a short label for the UI")
        pro_weight = float(f.get("pro_weight", 1.0))
        formats[fid] = DraftFormat(fid, f["name"], f["short"], f.get("description", ""), steps, pro_weight,
                                   float(f.get("enemy_pro_weight", pro_weight)),
                                   float(f.get("synergy_weight", pro_weight)),
                                   int(f.get("min_synergy_games", 10)), float(f.get("comp_weight", 1.0)),
                                   float(f.get("untested_weight", 0.0)),
                                   float(f.get("enemy_untested_weight", f.get("untested_weight", 0.0))),
                                   int(f.get("untested_below", 10)), f.get("pro_data", "mpl"),
                                   bool(f.get("test", False)))
    return formats


FORMATS: dict[str, DraftFormat] = _load()
