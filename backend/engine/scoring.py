"""Rank candidate heroes for the current draft step.

Every suggestion carries `factors` (points per reason, they add up to `score`) and
`evidence` (the raw facts behind them). The UI shows these, and the LLM explains
them; neither has to invent anything.

PICK score for team S choosing hero c:
  counters        + sum of how much c beats each enemy pick
  countered       - sum of how much each enemy pick beats c
  exposure        - strongest counter to c still available, if the enemy still has picks left
  lane            + bonus if c fills a lane S doesn't cover yet, - penalty if it doesn't
  meta            + ranked win rate above 50%, + pro presence (picked/banned rate)
                    x the format's pro_weight (MPL 1.0, Ranked 0.25: pro data is all MPL)
  synergy         + for each ally c was picked with in at least the format's min_synergy_games pro games:
                    (their win rate together - 50%), x the format's synergy_weight (same as
                    pro_weight unless set; Ranked sets 1.0). A duo that
                    lost more than it won counts against c. Smaller samples are ignored:
                    a 3-0 duo is luck as often as it is synergy.
  untested        - for a hero pros hardly touch (under the format's untested_below picks + bans
                    in pro games), x the format's untested_weight. A good ranked counter isn't
                    automatically a tournament pick. Off in Ranked.
  The three comp factors (comps.py explains the comps), all x the format's comp_weight:
  plan            + how well c fits the comp S looks most like and fills its gaps, - if it
                    doesn't fit. Counts little on the first pick, fully from the third.
  wheel           + how far c moves S towards comps that beat the enemy's, - if towards ones
                    that lose. Grows with enemy picks (full from 3): one pick says little.
  flex            + per extra comp c fits well, on S's first two picks: it hides the plan.

BAN score for team S banning hero c:
  threat          + sum of how much c beats S's current picks
  enemy_lane      + bonus if c would fill a lane the enemy still needs (only once they have picks)
  enemy_plan      + how much c would add to the enemy's comp, x comp_weight
  meta            + ranked win rate above 50%, + pro presence (weighted higher for bans)
                    x the format's enemy_pro_weight: a ban denies the enemy, so it counts
                    how much the ENEMY drafts by the pro meta (same as pro_weight unless the
                    format splits them; Ranked 5-stack: you 1.0, a ranked enemy 0.25)

  untested        as for picks, x enemy_untested_weight: would the enemy even pick it?

LANE CONFLICTS: without a lane filter, suggest() only offers picks that take an open lane.
The same goes for bans once the enemy has picks: a hero they have no lane for isn't worth a ban.

PRO DATA: `data` decides which pro games presence and duos come from. Callers load the format's
pro_data ("mpl", "mpl_pro_lanes", or "season" = tournament games since the last ranked season reset).
"season" also swaps in post-reset ranked win rates and has no counter edges (none are known to be
post-reset), so counters, countered, exposure and threat stay out of 5-stack scores.
With "season" and "mpl_pro_lanes", a hero loses the lanes pros (almost) never play them in (data.py: played_lanes).

LANE FILTER: suggest(..., lane="Jungle") ranks only heroes who can play that lane.
It doesn't change any score, it just narrows the list (so factors still add up).

Edges are in win-rate percentage points (pp), typically 1.5-5. The weights below put
the other factors on that same scale. They're a first guess: tune them by playing drafts.
"""
from dataclasses import dataclass, field

from backend.engine import comps
from backend.engine.data import GameData
from backend.engine.draft import DraftState, current_step, other

WEIGHTS = {
    "counters": 1.0,       # per pp
    "countered": 1.0,      # per pp
    "exposure": 0.5,       # per pp of the best remaining counter
    "lane_fill": 3.0,      # flat bonus
    "lane_duplicate": -4.0,  # flat penalty
    "win_rate": 0.3,       # per % above 50
    "pro_presence_pick": 2.0,  # x presence (0..1)
    "pro_presence_ban": 4.0,   # x presence (0..1)
    "threat": 1.0,         # per pp
    "enemy_lane": 1.0,     # flat bonus
    "synergy": 0.15,       # per % the duo won above 50 (a 70% duo = +3.0, like filling a lane)
    "plan": 8.0,           # x gain (a hero that fits perfectly and fills a gap: about 0.4)
    "wheel": 3.0,          # x change in wheel advantage (-2..+2)
    "flex": 0.4,           # per comp it fits beyond the first
    "enemy_plan": 4.0,     # x gain for the enemy's comp
    "untested": -6.0,      # a hero pros never touch; shrinks to 0 at the format's untested_below
}

PLAN_RAMP = (0.1, 0.5, 1.0)   # how much `plan` counts with 0, 1, 2+ allies
ENEMY_RAMP = (0.0, 1 / 3, 2 / 3, 1.0)  # how far to trust the enemy's comp with 0, 1, 2, 3+ picks
FLEX_FIT = 0.5                # a hero "fits" a comp from this hero fit
FLEX_PICKS = 2                # flex only matters while the plan is still hidden

LANES = ("EXP", "Jungle", "Mid", "Gold", "Roam")


@dataclass
class Suggestion:
    slug: str
    score: float
    factors: dict[str, float] = field(default_factory=dict)
    evidence: list[dict] = field(default_factory=list)


def lanes_covered(lane_options: list[tuple[str, ...]]) -> int:
    """Most distinct lanes these heroes can cover at once (one lane per hero).

    Heroes can have 2 lanes, so this tries assignments. With <= 5 heroes it's instant.
    """
    def best(i: int, used: frozenset) -> int:
        if i == len(lane_options):
            return 0
        result = best(i + 1, used)  # this hero doesn't take a new lane
        for lane in lane_options[i]:
            if lane not in used:
                result = max(result, 1 + best(i + 1, used | {lane}))
        return result
    return best(0, frozenset())


def team_lanes(team: list[str], data: GameData) -> list[tuple[str, ...]]:
    """The lanes each picked hero can take: the ones pros use if the whole team fits in those,
    else every lane they have (whoever picked Aulus + Fanny is playing Aulus EXP)."""
    options = [data.heroes[h].lanes for h in team]
    if lanes_covered(options) == len(team):
        return options
    return [data.heroes[h].all_lanes for h in team]


def _open_lanes(team: list[str], candidate: str, data: GameData) -> list[str]:
    """The candidate's lanes that the team still needs. Empty = picking it is a lane conflict."""
    options = team_lanes(team, data)
    covered = lanes_covered(options)
    return [x for x in data.heroes[candidate].lanes if lanes_covered(options + [(x,)]) > covered]


def _finish(c: str, factors: dict, evidence: list) -> Suggestion:
    """Drop zero factors (noise for the UI/LLM) and total the rest."""
    factors = {k: v + 0.0 for k, v in factors.items() if v}  # + 0.0 turns -0.0 into 0.0
    # + 0.0 after rounding: no factors gives the int 0, and a tiny negative rounds to -0.0; both become 0.0.
    return Suggestion(c, round(sum(factors.values()), 2) + 0.0, factors, evidence)


def _meta(c: str, data: GameData, presence_weight: float, format_weight: float, factors: dict, evidence: list):
    hero = data.heroes[c]
    factors["meta"] = round(WEIGHTS["win_rate"] * (hero.win_rate - 50)
                            + presence_weight * format_weight * data.presence(c), 2)
    evidence.append({"type": "meta", "win_rate": hero.win_rate,
                     "pro_presence": round(data.presence(c), 2), "pro_games": data.pro_games, "source": data.pro_label})


def _untested(c: str, data: GameData, weight: float, below: int, factors: dict, evidence: list):
    seen = data.seen.get(c, 0)
    if not weight or not data.seen_games or seen >= below:
        return
    factors["untested"] = round(WEIGHTS["untested"] * weight * (1 - seen / below), 2)
    evidence.append({"type": "untested", "seen": seen, "games": data.seen_games})


def _ramp(ramp: tuple[float, ...], picks: int) -> float:
    return ramp[min(picks, len(ramp) - 1)]


def _completes(team: list[str], c: str, data: GameData) -> tuple[str, float, list[str]]:
    """(the comp the team looks most like, how much c adds to it, the missing needs c brings)."""
    before = data.tags(team)
    tags = data.heroes[c].tags
    comp = comps.best(comps.shares(before or [tags], data.typical_fit))
    adds = [t for t in comps.missing(before, comp) if t in tags]
    return comp, comps.gain(before, tags, comp, data.typical_fit), adds


def _wheel(allies: list[str], enemies: list[str], c: str, data: GameData) -> tuple[float, dict | None]:
    """(change in our wheel advantage if we pick c, the comp pair behind most of it)."""
    typical = data.typical_fit
    theirs = comps.shares(data.tags(enemies), typical)
    before = comps.shares(data.tags(allies), typical)
    after = comps.shares(data.tags(allies + [c]), typical)
    change = comps.wheel(after, theirs) - comps.wheel(before, theirs)
    enemy = comps.best(theirs)
    # Which of our comps explains the change against their main comp? One we move towards if
    # there is one ("Catch beats Engage" is clearer than "less Split").
    moves = {a: (after[a] - before[a]) * comps.advantage(a, enemy) * (1 if change > 0 else -1) for a in comps.COMPS}
    towards = {a: v if after[a] > before[a] else 0.0 for a, v in moves.items()}
    comp = comps.best(towards if max(towards.values()) > 0 else moves)
    if moves[comp] <= 0:
        return change, None
    return change, {"type": "wheel", "comp": comp, "enemy_comp": enemy, "advantage": comps.advantage(comp, enemy),
                    "move": "towards" if after[comp] > before[comp] else "away"}


def _comp_factors(allies: list[str], enemies: list[str], c: str, weight: float, data: GameData,
                  factors: dict, evidence: list):
    if not data.heroes[c].tags:
        return
    comp, gain, adds = _completes(allies, c, data)
    factors["plan"] = round(WEIGHTS["plan"] * weight * _ramp(PLAN_RAMP, len(allies)) * gain, 2)
    if factors["plan"]:
        evidence.append({"type": "plan", "comp": comp, "adds": adds, "fits": "yes" if gain > 0 else "no"})

    if enemies:
        change, why = _wheel(allies, enemies, c, data)
        points = round(WEIGHTS["wheel"] * weight * _ramp(ENEMY_RAMP, len(enemies)) * change, 2)
        if points and why:  # no reason to show, no points
            factors["wheel"] = points
            evidence.append(why)

    if len(allies) < FLEX_PICKS:
        fits = [x for x in comps.COMPS if comps.hero_fit(data.heroes[c].tags, x) >= FLEX_FIT]
        if len(fits) > 1:
            factors["flex"] = round(WEIGHTS["flex"] * weight * (len(fits) - 1), 2)
            evidence.append({"type": "flex", "comps": fits})


def score_pick(state: DraftState, side: str, c: str, data: GameData) -> Suggestion:
    allies = state.heroes(side, "pick")
    enemies = state.heroes(other(side), "pick")
    factors, evidence = {}, []

    edges = [(e, data.edge(c, e)) for e in enemies if data.edge(c, e)]
    factors["counters"] = round(WEIGHTS["counters"] * sum(x for _, x in edges), 2)
    evidence += [{"type": "counters", "hero": e, "edge_pp": x} for e, x in edges]

    edges = [(e, data.edge(e, c)) for e in enemies if data.edge(e, c)]
    factors["countered"] = round(-WEIGHTS["countered"] * sum(x for _, x in edges), 2)
    evidence += [{"type": "countered_by", "hero": e, "edge_pp": x} for e, x in edges]

    if state.remaining(other(side), "pick") > 0:
        available = [h for h in data.heroes if h not in state.taken() and h != c]
        best = max(available, key=lambda h: data.edge(h, c), default=None)
        if best and data.edge(best, c):
            factors["exposure"] = round(-WEIGHTS["exposure"] * data.edge(best, c), 2)
            evidence.append({"type": "open_counter", "hero": best, "edge_pp": data.edge(best, c)})

    if lanes := _open_lanes(allies, c, data):
        factors["lane"] = WEIGHTS["lane_fill"]
        evidence.append({"type": "fills_lane", "lanes": lanes})
    else:
        factors["lane"] = WEIGHTS["lane_duplicate"]
        evidence.append({"type": "lane_taken", "lanes": list(data.heroes[c].lanes)})

    duos = [(a, *data.duo(c, a)) for a in allies]
    duos = [(a, games, wins) for a, games, wins in duos if games >= state.format.min_synergy_games]
    if duos:
        factors["synergy"] = round(WEIGHTS["synergy"] * state.format.synergy_weight
                                   * sum(100 * wins / games - 50 for _, games, wins in duos), 2)
        evidence += [{"type": "synergy", "hero": a, "games": games, "wins": wins, "source": data.pro_label} for a, games, wins in duos]

    _comp_factors(allies, enemies, c, state.format.comp_weight, data, factors, evidence)

    _meta(c, data, WEIGHTS["pro_presence_pick"], state.format.pro_weight, factors, evidence)
    _untested(c, data, state.format.untested_weight, state.format.untested_below, factors, evidence)
    return _finish(c, factors, evidence)


def score_ban(state: DraftState, side: str, c: str, data: GameData) -> Suggestion:
    allies = state.heroes(side, "pick")
    enemies = state.heroes(other(side), "pick")
    factors, evidence = {}, []

    edges = [(a, data.edge(c, a)) for a in allies if data.edge(c, a)]
    factors["threat"] = round(WEIGHTS["threat"] * sum(x for _, x in edges), 2)
    evidence += [{"type": "threatens", "hero": a, "edge_pp": x} for a, x in edges]

    if enemies and (lanes := _open_lanes(enemies, c, data)):
        factors["enemy_lane"] = WEIGHTS["enemy_lane"]
        evidence.append({"type": "enemy_needs_lane", "lanes": lanes})

    if enemies and data.heroes[c].tags:
        comp, gain, adds = _completes(enemies, c, data)
        points = round(WEIGHTS["enemy_plan"] * state.format.comp_weight * _ramp(ENEMY_RAMP, len(enemies)) * gain, 2)
        if points > 0:  # a hero that doesn't fit their comp is no reason to skip a ban
            factors["enemy_plan"] = points
            evidence.append({"type": "enemy_plan", "comp": comp, "adds": adds})

    _meta(c, data, WEIGHTS["pro_presence_ban"], state.format.enemy_pro_weight, factors, evidence)
    _untested(c, data, state.format.enemy_untested_weight, state.format.untested_below, factors, evidence)
    return _finish(c, factors, evidence)


def suggest(state: DraftState, data: GameData, n: int = 5, lane: str | None = None) -> list[Suggestion]:
    """Top-n suggestions for whoever acts at the current step ([] if the draft is over).

    lane: one of LANES to rank only heroes who can play it, or None for every hero.
    """
    if lane is not None and lane not in LANES:
        raise ValueError(f"unknown lane {lane!r}; expected one of {', '.join(LANES)}")
    step = current_step(state)
    if step is None:
        return []
    score = score_pick if step.action == "pick" else score_ban
    candidates = [h for h in data.heroes if h not in state.taken()
                  and (lane is None or lane in data.heroes[h].lanes)]
    ranked = sorted((score(state, step.side, c, data) for c in candidates),
                    key=lambda s: (-s.score, s.slug))  # slug breaks ties -> deterministic
    if lane is None:  # with a lane filter the user asked for that lane
        if step.action == "pick":
            ranked = [s for s in ranked if s.factors["lane"] > 0] or ranked
        elif state.heroes(other(step.side), "pick"):  # don't ban what the enemy has no lane for
            ranked = [s for s in ranked if "enemy_lane" in s.factors] or ranked
    return ranked[:n]
