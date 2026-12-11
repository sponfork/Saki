"""Saki draft engine: deterministic pick/ban suggestions. No LLM in here.

Typical use:
    from backend.engine import load_game_data, new_draft, apply, suggest
    data = load_game_data()
    state = new_draft("mpl")
    state = apply(state, "fanny", data)        # blue bans Fanny
    for s in suggest(state, data):             # red's ban suggestions
        print(s.slug, s.score, s.factors)
"""
from backend.engine.data import GameData, load_game_data
from backend.engine.draft import SKIP, DraftError, DraftState, apply, current_step, new_draft
from backend.engine.formats import FORMATS, Step
from backend.engine.matchup import matchup
from backend.engine.profile import hero_profile
from backend.engine.scoring import LANES, Suggestion, suggest

__all__ = [
    "GameData", "load_game_data", "SKIP", "DraftError", "DraftState", "apply", "current_step",
    "new_draft", "hero_profile", "matchup", "FORMATS", "LANES", "Step", "Suggestion", "suggest",
]
