"""Draft state: which format, and which hero was chosen at each step so far.

The state is just the list of heroes in step order. Everything else (whose turn,
each team's picks and bans) is derived from it, so it can never get out of sync.
apply() returns a new state instead of changing the old one.
"""
from dataclasses import dataclass

from backend.engine.data import GameData
from backend.engine.formats import FORMATS, DraftFormat, Step


class DraftError(ValueError):
    pass


# Placeholder for a ban nobody made. Lets a user skip straight to the picks.
# It only ever fills a ban step and is never treated as a hero.
SKIP = "skip"


@dataclass(frozen=True)
class DraftState:
    format_id: str
    choices: tuple[str, ...] = ()   # hero slug for each completed step, in order

    @property
    def format(self) -> DraftFormat:
        return FORMATS[self.format_id]

    @property
    def done(self) -> bool:
        return len(self.choices) >= len(self.format.steps)

    def taken(self) -> set[str]:
        return set(self.choices) - {SKIP}

    def heroes(self, side: str, action: str) -> list[str]:
        """e.g. heroes("blue", "pick") -> blue's picks so far, in order."""
        return [hero for step, hero in zip(self.format.steps, self.choices)
                if step.side == side and step.action == action and hero != SKIP]

    def remaining(self, side: str, action: str) -> int:
        """How many more picks/bans `side` will make after the current step."""
        later = self.format.steps[len(self.choices) + 1:]
        return sum(1 for s in later if s.side == side and s.action == action)


def new_draft(format_id: str) -> DraftState:
    if format_id not in FORMATS:
        raise DraftError(f"unknown format {format_id!r}; known: {sorted(FORMATS)}")
    return DraftState(format_id)


def current_step(state: DraftState) -> Step | None:
    return None if state.done else state.format.steps[len(state.choices)]


def apply(state: DraftState, hero: str, data: GameData) -> DraftState:
    """Make the current step's pick/ban. Raises DraftError if it isn't legal."""
    if state.done:
        raise DraftError("draft is already complete")
    if hero == SKIP:
        if current_step(state).action != "ban":
            raise DraftError("only a ban can be skipped")
        return DraftState(state.format_id, state.choices + (SKIP,))
    if hero not in data.heroes:
        raise DraftError(f"unknown hero {hero!r}")
    if hero in state.taken():
        raise DraftError(f"{hero} is already picked or banned")
    return DraftState(state.format_id, state.choices + (hero,))


def other(side: str) -> str:
    return "red" if side == "blue" else "blue"
