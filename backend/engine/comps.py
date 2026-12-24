"""Team comps: what kind of team five heroes make, and which kind beats which.

The rules are Lav's five comps ("How MPL Teams Build the Perfect Draft",
https://www.youtube.com/watch?v=8I8pkqUY1kY). Each hero has tags for what it does
(data/hero_tags.json, kept by hand), each comp needs some of those tags, and:

  hero fit    share of the comp's needs that one hero has (0..1). The first need is the one the
              comp can't work without, so it counts twice.
  gain        what one more hero adds: how well it fits, plus the missing needs it covers
  shares      how much the team looks like each comp, adding up to 1: its average hero fit
              divided by a typical hero's, cubed so the best match stands out. Without the
              division every team would read as Catch, because burst and mobile are common.

Flexible heroes spread the shares, so an early draft reads as "open". A comp is only named
from the second pick, and only when it is clearly ahead of the next one.
Pure functions: tags in, numbers out. A hero without tags fits nothing.
"""
# The first need of each comp counts twice.
NEEDS = {
    "engage": ("initiator", "long_cc", "aoe", "burst"),
    "poke": ("range", "spam", "mobile", "early"),
    "split": ("mobile", "duelist", "flanker", "objective"),
    "catch": ("long_cc", "burst", "mobile"),
    "protect": ("scaling", "peel", "frontline"),
}
COMPS = tuple(NEEDS)
TAGS = ("initiator", "long_cc", "aoe", "burst", "range", "spam", "mobile", "early",
        "duelist", "flanker", "objective", "scaling", "peel", "frontline")

# BEATS[(a, b)]: how strongly comp a beats comp b. 2 = big advantage, 1 = slight.
BEATS = {
    ("engage", "split"): 2, ("engage", "poke"): 1,
    ("poke", "protect"): 2, ("poke", "catch"): 1,
    ("split", "poke"): 2, ("split", "protect"): 1,
    ("catch", "engage"): 2, ("catch", "split"): 1,
    ("protect", "catch"): 2, ("protect", "engage"): 1,
}
MIN_PICKS = 2      # one hero is not a plan
CLEAR_LEAD = 0.1   # the best comp's share must be this far ahead of the next one to be named

Team = list[tuple[str, ...]]  # the tags of each hero on a team


def advantage(a: str, b: str) -> int:
    """+2/+1 if comp a beats comp b, -2/-1 if it loses, 0 for the same comp."""
    return BEATS.get((a, b), 0) - BEATS.get((b, a), 0)


def hero_fit(tags: tuple[str, ...], comp: str) -> float:
    needs = NEEDS[comp]
    points = sum(1 for t in needs if t in tags) + (needs[0] in tags)  # the first need counts twice
    return points / (len(needs) + 1)


def missing(team: Team, comp: str) -> list[str]:
    """The comp's needs that nobody on the team covers."""
    return [t for t in NEEDS[comp] if not any(t in tags for tags in team)]


def _average_fit(team: Team, comp: str) -> float:
    return sum(hero_fit(tags, comp) for tags in team) / len(team)


def gain(team: Team, tags: tuple[str, ...], comp: str, typical: dict[str, float]) -> float:
    """How much a hero with these tags adds to the comp: half how much better it fits than a
    typical hero, half the share of needs it covers that nobody covered yet. Negative = it
    doesn't fit and brings nothing new."""
    needs = NEEDS[comp]
    new = [t for t in missing(team, comp) if t in tags]
    covers = (len(new) + (needs[0] in new)) / (len(needs) + 1)
    return 0.5 * (hero_fit(tags, comp) - typical[comp]) + 0.5 * covers


def shares(team: Team, typical: dict[str, float]) -> dict[str, float]:
    """How much the team looks like each comp (adds up to 1). All equal when nothing is known."""
    lifts = {c: _average_fit(team, c) / typical[c] if team and typical[c] else 0.0 for c in COMPS}
    cubes = {c: x * x * x for c, x in lifts.items()}
    total = sum(cubes[c] for c in COMPS)
    return {c: cubes[c] / total if total else 1 / len(COMPS) for c in COMPS}


def best(values: dict[str, float]) -> str:
    """The comp with the highest value (ties: the first in COMPS)."""
    return max(COMPS, key=lambda c: values[c])


def wheel(ours: dict[str, float], theirs: dict[str, float]) -> float:
    """Expected advantage between two shares: -2 (they beat us) to +2 (we beat them)."""
    return sum(ours[a] * theirs[b] * advantage(a, b) for a in COMPS for b in COMPS)


def named(team: Team, typical: dict[str, float]) -> str | None:
    """The team's comp, or None while it's too early or too close to call."""
    if len(team) < MIN_PICKS:
        return None
    s = shares(team, typical)
    top, second = sorted(s.values(), reverse=True)[:2]
    return best(s) if top - second >= CLEAR_LEAD else None


def report(team: Team, typical: dict[str, float]) -> dict:
    """What the UI shows for one side: its comp (None = still open), the shares, what's missing."""
    name = named(team, typical)
    return {"name": name, "shares": {c: round(v, 2) + 0.0 for c, v in shares(team, typical).items()},
            "missing": missing(team, name) if name else []}
