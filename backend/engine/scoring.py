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

BAN score for team S banning hero c:
  threat          + sum of how much c beats S's current picks
  enemy_lane      + bonus if c would fill a lane the enemy still needs (only once they have picks)
  meta            + ranked win rate above 50%, + pro presence (weighted higher for bans)
                    x the format's enemy_pro_weight: a ban denies the enemy, so it counts
                    how much the ENEMY drafts by the pro meta (same as pro_weight unless the
                    format splits them; Ranked 5-stack: you 1.0, a ranked enemy 0.25)

PRO DATA: `data` decides which pro games presence and duos come from. Callers load the format's
pro_data ("mpl", or "season" = tournament games since the last ranked season reset).

LANE FILTER: suggest(..., lane="Jungle") ranks only heroes who can play that lane.
It doesn't change any score, it just narrows the list (so factors still add up).

Edges are in win-rate percentage points (pp), typically 1.5-5. The weights below put
the other factors on that same scale. They're a first guess: tune them by playing drafts.
"""
from dataclasses import dataclass, field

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
}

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


def _fills_lane(team: list[str], candidate: str, data: GameData) -> bool:
    options = [data.heroes[h].lanes for h in team]
    return lanes_covered(options + [data.heroes[candidate].lanes]) > lanes_covered(options)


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

    if _fills_lane(allies, c, data):
        factors["lane"] = WEIGHTS["lane_fill"]
        evidence.append({"type": "fills_lane", "lanes": list(data.heroes[c].lanes)})
    else:
        factors["lane"] = WEIGHTS["lane_duplicate"]
        evidence.append({"type": "lane_taken", "lanes": list(data.heroes[c].lanes)})

    duos = [(a, *data.duo(c, a)) for a in allies]
    duos = [(a, games, wins) for a, games, wins in duos if games >= state.format.min_synergy_games]
    if duos:
        factors["synergy"] = round(WEIGHTS["synergy"] * state.format.synergy_weight
                                   * sum(100 * wins / games - 50 for _, games, wins in duos), 2)
        evidence += [{"type": "synergy", "hero": a, "games": games, "wins": wins, "source": data.pro_label} for a, games, wins in duos]

    _meta(c, data, WEIGHTS["pro_presence_pick"], state.format.pro_weight, factors, evidence)
    return _finish(c, factors, evidence)


def score_ban(state: DraftState, side: str, c: str, data: GameData) -> Suggestion:
    allies = state.heroes(side, "pick")
    enemies = state.heroes(other(side), "pick")
    factors, evidence = {}, []

    edges = [(a, data.edge(c, a)) for a in allies if data.edge(c, a)]
    factors["threat"] = round(WEIGHTS["threat"] * sum(x for _, x in edges), 2)
    evidence += [{"type": "threatens", "hero": a, "edge_pp": x} for a, x in edges]

    if enemies and _fills_lane(enemies, c, data):
        factors["enemy_lane"] = WEIGHTS["enemy_lane"]
        evidence.append({"type": "enemy_needs_lane", "lanes": list(data.heroes[c].lanes)})

    _meta(c, data, WEIGHTS["pro_presence_ban"], state.format.enemy_pro_weight, factors, evidence)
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
    return ranked[:n]
