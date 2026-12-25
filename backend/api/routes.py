"""HTTP endpoints. Thin layer: validate input, call the engine, shape the output."""
import logging
from collections import OrderedDict

from fastapi import APIRouter, Depends, HTTPException

from backend.api.schemas import DraftIn, ExplainOut, FormatOut, HeroOut, HeroProfileOut, StepOut, SuggestOut, SuggestionOut
from backend.config import get_settings
from backend.engine import FORMATS, DraftError, GameData, apply, current_step, hero_profile, load_game_data, matchup, new_draft, suggest
from backend.engine.draft import DraftState
from backend.llm.saki import Explainer, GroqExplainer, LLMBusy, build_messages, explain

log = logging.getLogger(__name__)
router = APIRouter()

# Same draft position -> same facts -> reuse Saki's answer. Saves the small free LLM quota.
_EXPLAIN_CACHE: OrderedDict[tuple, str] = OrderedDict()
_EXPLAIN_CACHE_SIZE = 512


def get_data() -> GameData:
    return load_game_data()


def draft_data(body: DraftIn) -> GameData:
    """The data this draft's format learns from. An unknown format is rejected later, in _replay."""
    fmt = FORMATS.get(body.format)
    return load_game_data(fmt.pro_data) if fmt else load_game_data()


def get_explainer() -> Explainer | None:
    s = get_settings()
    return GroqExplainer(s.groq_api_key, s.groq_model) if s.groq_api_key else None


def _replay(body: DraftIn, data: GameData) -> DraftState:
    """Rebuild the draft from the list of choices, checking every move is legal."""
    try:
        state = new_draft(body.format)
        for hero in body.choices:
            state = apply(state, hero, data)
    except DraftError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return state


def _suggest_out(state: DraftState, data: GameData, n: int, lane: str | None = None) -> SuggestOut:
    step = current_step(state)
    return SuggestOut(
        format=state.format_id,
        done=state.done,
        step=StepOut(index=len(state.choices), side=step.side, action=step.action,
                     simultaneous=step.simultaneous) if step else None,
        suggestions=[SuggestionOut(slug=s.slug, name=data.heroes[s.slug].name, score=s.score,
                                   factors=s.factors, evidence=s.evidence)
                     for s in suggest(state, data, n, lane)],
        matchup=matchup(state, data),
    )


@router.get("/health")
def health():
    return {"ok": True, "llm_configured": get_settings().groq_api_key is not None}


@router.get("/heroes", response_model=list[HeroOut])
def heroes(data: GameData = Depends(get_data)):
    return [HeroOut(slug=h.slug, name=h.name, roles=list(h.roles), lanes=list(h.lanes),
                    win_rate=h.win_rate, peak_phase=h.peak_phase, weak_phase=h.weak_phase,
                    tags=list(h.tags), tags_checked=h.tags_checked)
            for h in sorted(data.heroes.values(), key=lambda h: h.name)]


@router.get("/heroes/{slug}", response_model=HeroProfileOut)
def hero(slug: str, data: GameData = Depends(get_data)):
    if slug not in data.heroes:
        raise HTTPException(status_code=404, detail=f"unknown hero {slug!r}")
    return hero_profile(slug, data)


@router.get("/formats", response_model=list[FormatOut])
def formats():
    return [FormatOut(id=f.id, name=f.name, short=f.short, test=f.test, description=f.description,
                      steps=[StepOut(index=i, side=s.side, action=s.action, simultaneous=s.simultaneous)
                             for i, s in enumerate(f.steps)],
                      lanes={h.slug: list(h.lanes) for h in load_game_data(f.pro_data).heroes.values()
                             if h.lanes != h.all_lanes},
                      win_rates={h.slug: h.win_rate for h in load_game_data(f.pro_data).heroes.values()
                                 if h.win_rate != load_game_data().heroes[h.slug].win_rate},
                      counters=bool(load_game_data(f.pro_data).beats))
            for f in FORMATS.values()]


@router.post("/draft/suggest", response_model=SuggestOut)
def draft_suggest(body: DraftIn):
    data = draft_data(body)
    return _suggest_out(_replay(body, data), data, body.n, body.lane)


@router.post("/draft/explain", response_model=ExplainOut)
def draft_explain(body: DraftIn, explainer: Explainer | None = Depends(get_explainer)):
    if explainer is None:
        raise HTTPException(status_code=503, detail="Saki's commentary is off: GROQ_API_KEY is not set.")
    data = draft_data(body)
    state = _replay(body, data)
    if state.done:
        raise HTTPException(status_code=422, detail="draft is complete; nothing to explain")
    out = _suggest_out(state, data, min(body.n, 5), body.lane)  # Saki talks about the top few only
    # Rebuild Suggestion objects from the engine (never from the request) for the prompt.
    messages = build_messages(state, suggest(state, data, len(out.suggestions), body.lane), data, body.lane)
    key = (state.format_id, state.choices, body.lane)  # each lane filter gets its own answer
    if key in _EXPLAIN_CACHE:
        _EXPLAIN_CACHE.move_to_end(key)
        return ExplainOut(**out.model_dump(), explanation=_EXPLAIN_CACHE[key], model=get_settings().groq_model)
    try:
        text = explain(explainer, messages)
    except LLMBusy:
        raise HTTPException(status_code=429, detail="Saki is busy right now (free API limit). Try again in a few seconds.")
    except Exception:
        log.exception("LLM call failed")
        raise HTTPException(status_code=502, detail="Saki couldn't reach the language model; try again.")
    _EXPLAIN_CACHE[key] = text
    if len(_EXPLAIN_CACHE) > _EXPLAIN_CACHE_SIZE:
        _EXPLAIN_CACHE.popitem(last=False)  # drop the oldest
    return ExplainOut(**out.model_dump(), explanation=text, model=get_settings().groq_model)
