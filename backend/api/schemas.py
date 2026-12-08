"""Request/response shapes. FastAPI validates incoming JSON against these and
uses them to generate the interactive docs at /docs."""
from pydantic import BaseModel, Field


class DraftIn(BaseModel):
    format: str = Field("mpl", description="draft format id, see GET /formats")
    choices: list[str] = Field(default_factory=list, max_length=40,
                               description='hero slug chosen at each completed step, in order; "skip" for a skipped ban')
    n: int = Field(5, ge=1, le=20, description="how many suggestions to return")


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


class SuggestOut(BaseModel):
    format: str
    done: bool
    step: StepOut | None
    suggestions: list[SuggestionOut]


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


class FormatOut(BaseModel):
    id: str
    name: str
    description: str
    steps: list[StepOut]
