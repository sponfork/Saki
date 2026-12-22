"""Saki's voice: turn the engine's suggestions into coaching commentary.

The LLM never sees raw data files and never chooses heroes. It gets a fact sheet
built from the engine's evidence and is told to use only those facts.
"""
import re
from typing import Protocol

from backend.engine.data import GameData
from backend.engine.draft import DraftState, current_step, other
from backend.engine.scoring import Suggestion

SYSTEM_PROMPT = """You are Saki, a sharp, confident Mobile Legends: Bang Bang draft coach.

You will get a FACT SHEET: the draft so far and the engine's top suggestions for the
current turn, each with the evidence behind it.

Rules:
- Use ONLY heroes and numbers from the fact sheet. Never invent stats, matchups or heroes.
- Copy numbers exactly as written. Only call one option better on a stat if its number is
  actually larger (+2.7pp is a bigger edge than +2.5pp).
- Recommend the #1 option first, then briefly mention 1-2 alternatives and when you'd prefer them.
- Explain in plain player language: who it counters, what lane it fills, which of our picks it
  pairs with in pro play, what risk it carries.
- "pp" means win-rate percentage points gained in that matchup in ranked games.
- At most 100 words. No headings, no tables. Speak to the team as "we".
"""


class LLMBusy(Exception):
    """The LLM provider is rate-limiting us (Groq free tier: ~1000 output tokens/minute)."""


class Explainer(Protocol):
    """Anything that turns chat messages into text. Tests use a fake one."""
    def complete(self, messages: list[dict]) -> str: ...


def _names(slugs: list[str], data: GameData) -> str:
    return ", ".join(data.heroes[s].name for s in slugs) or "none"


def _evidence_line(e: dict, data: GameData) -> str | None:
    name = lambda s: data.heroes[s].name  # noqa: E731
    t = e["type"]
    if t == "counters":
        return f"counters enemy {name(e['hero'])} (+{e['edge_pp']}pp)"
    if t == "countered_by":
        return f"is countered by enemy {name(e['hero'])} ({e['edge_pp']}pp against us)"
    if t == "open_counter":
        return f"risk: {name(e['hero'])} is still available and counters it (+{e['edge_pp']}pp)"
    if t == "fills_lane":
        return f"fills a lane we still need ({'/'.join(e['lanes'])})"
    if t == "lane_taken":
        return f"its lane is already covered ({'/'.join(e['lanes'])})"
    if t == "threatens":
        return f"would counter our {name(e['hero'])} (+{e['edge_pp']}pp)"
    if t == "enemy_needs_lane":
        return f"enemy still needs its lane ({'/'.join(e['lanes'])})"
    if t == "synergy":
        return (f"picked with our {name(e['hero'])} in {e['games']} {e['source']} games, "
                f"won {e['wins']} ({round(100 * e['wins'] / e['games'])}%)")
    if t == "meta":
        return f"ranked win rate {e['win_rate']}%, picked/banned in {round(e['pro_presence'] * 100)}% of {e['pro_games']} {e['source']} games"
    return None


def build_messages(state: DraftState, suggestions: list[Suggestion], data: GameData,
                   lane: str | None = None) -> list[dict]:
    step = current_step(state)
    if step is None:
        raise ValueError("draft is complete; nothing to explain")
    us, them = step.side, other(step.side)

    lines = [
        f"Format: {state.format.name}",
        f"Current turn: {us} side {step.action.upper()}",
        f"Our picks: {_names(state.heroes(us, 'pick'), data)}",
        f"Enemy picks: {_names(state.heroes(them, 'pick'), data)}",
        f"Our bans: {_names(state.heroes(us, 'ban'), data)}",
    ]
    # In ranked the bans are blind: don't let Saki talk about enemy bans we couldn't see yet.
    if not step.simultaneous:
        lines.append(f"Enemy bans: {_names(state.heroes(them, 'ban'), data)}")
    lines.append("")
    if lane:
        lines.append(f"The user asked for {lane} lane options only.")
    lines.append(f"Engine's top {step.action} options (higher score = better):")
    for i, s in enumerate(suggestions, 1):
        facts = [x for e in s.evidence if (x := _evidence_line(e, data))]
        lines.append(f"{i}. {data.heroes[s.slug].name} (score {s.score}): " + "; ".join(facts))

    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": "FACT SHEET\n" + "\n".join(lines)},
    ]


NUMBER_RE = re.compile(r"\d+(?:\.\d+)?")


def unknown_numbers(text: str, fact_sheet: str) -> list[str]:
    """Numbers in Saki's reply that aren't in the fact sheet (ignoring small counts like '2 options')."""
    allowed = set(NUMBER_RE.findall(fact_sheet))
    return [n for n in NUMBER_RE.findall(text) if n not in allowed and not (n.isdigit() and int(n) <= 5)]


def explain(explainer: Explainer, messages: list[dict]) -> str:
    """Ask for commentary; if it contains numbers we never gave it, ask once for a rewrite."""
    text = explainer.complete(messages)
    bad = unknown_numbers(text, messages[-1]["content"])
    if bad:
        retry = messages + [
            {"role": "assistant", "content": text},
            {"role": "user", "content": f"These numbers are not in the fact sheet: {', '.join(bad)}. "
                                        "Rewrite using only numbers from the fact sheet."},
        ]
        text = explainer.complete(retry)
    return text


class GroqExplainer:
    def __init__(self, api_key: str, model: str):
        from groq import Groq  # imported here so tests and the engine don't need it loaded
        self.client = Groq(api_key=api_key, timeout=30.0)
        self.model = model

    def complete(self, messages: list[dict]) -> str:
        import groq
        try:
            res = self.client.chat.completions.create(
                model=self.model, messages=messages, max_tokens=300, temperature=0.3)
        except groq.RateLimitError as e:
            raise LLMBusy() from e
        return (res.choices[0].message.content or "").strip()
