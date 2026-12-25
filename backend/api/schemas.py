"""Request/response shapes. FastAPI validates incoming JSON against these and
uses them to generate the interactive docs at /docs."""
from typing import Literal

from pydantic import BaseModel, Field


class DraftIn(BaseModel):
    format: str = Field("mpl", description="draft format id, see GET /formats")
    choices: list[str] = Field(default_factory=list, max_length=40,
                               description='hero slug chosen at each completed step, in order; "skip" for a skipped ban')
    n: int = Field(5, ge=1, le=20, description="how many suggestions to return")
    lane: Literal["EXP", "Jungle", "Mid", "Gold", "Roam"] | None = Field(
        None, description="only suggest heroes who can play this lane (null = any lane)")


class StepOut(BaseModel):
    index: int
    side: str
    action: str
    simultaneous: bool


class SuggestionOut(BaseModel):
    slug: str
    name: str
    score: float
    factors: dict[str, float]
    evidence: list[dict]


class CompOut(BaseModel):
    name: str | None            # engage, poke, split, catch, protect; None = still open
    shares: dict[str, float]    # how much the side looks like each comp, adds up to about 1
    missing: list[str]          # tags the named comp still needs


class SideReportOut(BaseModel):
    score: float
    factors: dict[str, float]
    evidence: list[dict]
    plan: list[dict]   # game-plan tips, see backend/engine/matchup.py
    comp: CompOut


class MatchupOut(BaseModel):
    blue: SideReportOut
    red: SideReportOut
    margin: float                                        # blue's score minus red's
    verdict: Literal["blue", "red", "even"] | None       # None until both sides have picked
    comp_edge: int | None  # blue's advantage on the comp wheel, -2..2; None until both comps are named


class SuggestOut(BaseModel):
    format: str
    done: bool
    step: StepOut | None
    suggestions: list[SuggestionOut]
    matchup: MatchupOut


class ExplainOut(SuggestOut):
    explanation: str
    model: str


class HeroOut(BaseModel):
    slug: str
    name: str
    roles: list[str]
    lanes: list[str]
    win_rate: float
    peak_phase: str | None
    weak_phase: str | None
    tags: list[str]       # what the hero does, see backend/engine/comps.py
    tags_checked: bool    # confirmed by the owner


class FormatOut(BaseModel):
    id: str
    name: str
    short: str
    test: bool  # a test mode, shown apart from the main formats
    description: str
    steps: list[StepOut]
    lanes: dict[str, list[str]]  # heroes this format plays in fewer lanes than /heroes lists
    win_rates: dict[str, float]  # heroes whose win rate differs from /heroes (current season only)
    counters: bool               # False when this format has no counter data to trust


class Edge(BaseModel):
    slug: str
    name: str
    edge_pp: float


class Duo(BaseModel):
    slug: str
    name: str
    games: int
    wins: int


class ProOut(BaseModel):
    games: int   # total pro games in the data set
    picks: int
    bans: int
    wins: int


class HeroProfileOut(BaseModel):
    slug: str
    name: str
    title: str
    roles: list[str]
    lanes: list[str]
    win_rate: float
    strong_against: list[Edge]
    countered_by: list[Edge]
    pro: ProOut
    duos: list[Duo]
