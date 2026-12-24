"""Compare the two drafts: whose picks are stronger, and how each side should play.

Pure: draft state + data in, dict out. Same scale and WEIGHTS as scoring.py, so a
"point" here means the same thing as in a pick suggestion.

DRAFT SCORE for side S (only its picks count, bans don't):
  counters   + sum of how much each S pick beats each enemy pick (pp)
  lane       - lane_duplicate penalty for every pick that can't get a lane of its own
  meta       + ranked win rate above 50%, summed over S's picks (no pro presence:
               popularity isn't strength)
The side ahead by at least EVEN_MARGIN points has the stronger draft; closer is "even".
This is a draft edge from counter data, not a win prediction.

COMP for side S (comps.py): its team comp, or "still open", and what the comp is missing.
`comp_edge` is blue's advantage on the wheel (-2..+2) once both comps are named. It is kept out
of the margin: over 557 pro games the wheel didn't predict winners (scripts/backtest.py).

GAME PLAN for side S: a list of tips, each one a fact from the data (the UI words it):
  timing        most S picks peak in one phase (early/mid/late); lists enemies weak then
  key_matchup   S's biggest counter edge into an enemy pick
  watch_out     the enemy's biggest counter edge into an S pick
  teamfight     S has a Tank and a Mage
  pickoff       S has 2+ Assassins
  protect_carry S has a Marksman plus a Tank or Support to guard them
  no_frontline  3+ picks and still no Tank or Support
"""
from backend.engine import comps
from backend.engine.data import GameData
from backend.engine.draft import DraftState, other
from backend.engine.scoring import WEIGHTS, lanes_covered

EVEN_MARGIN = 2.0   # points; closer than this and neither draft is clearly ahead
PHASES = ("early", "mid", "late")


def _side_score(picks: list[str], enemies: list[str], data: GameData) -> dict:
    factors, evidence = {}, []

    edges = [(a, e, data.edge(a, e)) for a in picks for e in enemies if data.edge(a, e)]
    factors["counters"] = round(WEIGHTS["counters"] * sum(x for _, _, x in edges), 2)
    evidence += [{"type": "counters", "hero": a, "target": e, "edge_pp": x} for a, e, x in edges]

    missing = len(picks) - lanes_covered([data.heroes[h].lanes for h in picks])
    factors["lane"] = WEIGHTS["lane_duplicate"] * missing
    if missing:
        evidence.append({"type": "lane_clash", "picks_without_lane": missing})

    factors["meta"] = round(WEIGHTS["win_rate"] * sum(data.heroes[h].win_rate - 50 for h in picks), 2)
    evidence += [{"type": "win_rate", "hero": h, "win_rate": data.heroes[h].win_rate} for h in picks]

    factors = {k: v + 0.0 for k, v in factors.items() if v}  # drop zeros, -0.0 -> 0.0
    return {"score": round(sum(factors.values()), 2) + 0.0, "factors": factors, "evidence": evidence}


def _best_edge(attackers: list[str], targets: list[str], data: GameData) -> tuple[str, str, float] | None:
    edges = [(a, e, data.edge(a, e)) for a in attackers for e in targets if data.edge(a, e)]
    return min(edges, key=lambda t: (-t[2], t[0], t[1]), default=None)  # biggest edge, ties by slug


def _plan(picks: list[str], enemies: list[str], data: GameData) -> list[dict]:
    tips = []
    by_phase = {p: [h for h in picks if data.heroes[h].peak_phase == p] for p in PHASES}
    top = max(len(v) for v in by_phase.values())
    leaders = [p for p in PHASES if len(by_phase[p]) == top]
    if top and len(leaders) == 1:  # a clear power spike; a tie says nothing
        phase = leaders[0]
        tips.append({"type": "timing", "phase": phase, "heroes": by_phase[phase],
                     "enemies_weak": [e for e in enemies if data.heroes[e].weak_phase == phase]})

    best = _best_edge(picks, enemies, data)
    if best:
        tips.append({"type": "key_matchup", "hero": best[0], "target": best[1], "edge_pp": best[2]})
    worst = _best_edge(enemies, picks, data)
    if worst:
        tips.append({"type": "watch_out", "hero": worst[0], "target": worst[1], "edge_pp": worst[2]})

    def having(*roles):
        return [h for h in picks if any(r in data.heroes[h].roles for r in roles)]
    tanks, mages, assassins, marksmen = having("Tank"), having("Mage"), having("Assassin"), having("Marksman")
    guards = having("Tank", "Support")
    if tanks and mages:
        tips.append({"type": "teamfight", "heroes": tanks + [h for h in mages if h not in tanks]})
    if len(assassins) >= 2:
        tips.append({"type": "pickoff", "heroes": assassins})
    if marksmen and guards:
        tips.append({"type": "protect_carry", "heroes": marksmen, "guards": guards})
    if len(picks) >= 3 and not guards:
        tips.append({"type": "no_frontline", "heroes": []})
    return tips


def matchup(state: DraftState, data: GameData) -> dict:
    """Both sides' draft scores, the verdict, and a game plan for each side.

    verdict: "blue" / "red" (stronger draft), "even", or None until both sides have picked.
    margin: blue's score minus red's.
    """
    out = {}
    for side in ("blue", "red"):
        picks, enemies = state.heroes(side, "pick"), state.heroes(other(side), "pick")
        out[side] = {**_side_score(picks, enemies, data), "plan": _plan(picks, enemies, data),
                     "comp": comps.report(data.tags(picks), data.typical_fit)}
    margin = round(out["blue"]["score"] - out["red"]["score"], 2) + 0.0  # + 0.0 after rounding: no "-0.0"
    if not (state.heroes("blue", "pick") and state.heroes("red", "pick")):
        verdict = None
    elif abs(margin) < EVEN_MARGIN:
        verdict = "even"
    else:
        verdict = "blue" if margin > 0 else "red"
    blue, red = out["blue"]["comp"]["name"], out["red"]["comp"]["name"]
    comp_edge = comps.advantage(blue, red) if blue and red else None
    return {**out, "margin": margin, "verdict": verdict, "comp_edge": comp_edge}
