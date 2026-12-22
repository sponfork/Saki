/**
 * Rank candidate heroes for the current draft step. Port of backend/engine/scoring.py:
 * same WEIGHTS, same factors, same evidence, same numbers (see test/parity.test.ts).
 * Read the docstring in scoring.py for what each factor means.
 */
import { duo, edge, presence, type GameData } from './data'
import { currentStep, formatOf, heroes, other, remaining, taken, type DraftState } from './draft'
import type { Side } from './formats'
import { round2 } from './pyround'

// Keep in sync with WEIGHTS in backend/engine/scoring.py (the parity test will fail if not).
export const WEIGHTS = {
  counters: 1.0,
  countered: 1.0,
  exposure: 0.5,
  lane_fill: 3.0,
  lane_duplicate: -4.0,
  win_rate: 0.3,
  pro_presence_pick: 2.0,
  pro_presence_ban: 4.0,
  threat: 1.0,
  enemy_lane: 1.0,
  synergy: 0.15,
}

/** Pro duos need this many games together to count (see MIN_SYNERGY_GAMES in scoring.py). */
export const MIN_SYNERGY_GAMES = 10

export type Evidence = Record<string, string | number | string[]>

export interface Suggestion {
  slug: string
  score: number
  factors: Record<string, number>
  evidence: Evidence[]
}

/** Most distinct lanes these heroes can cover at once (one lane per hero). */
export function lanesCovered(laneOptions: string[][]): number {
  const best = (i: number, used: Set<string>): number => {
    if (i === laneOptions.length) return 0
    let result = best(i + 1, used)
    for (const lane of laneOptions[i]) {
      if (!used.has(lane)) result = Math.max(result, 1 + best(i + 1, new Set([...used, lane])))
    }
    return result
  }
  return best(0, new Set())
}

function fillsLane(team: string[], candidate: string, data: GameData): boolean {
  const options = team.map((h) => data.heroes.get(h)!.lanes)
  return lanesCovered([...options, data.heroes.get(candidate)!.lanes]) > lanesCovered(options)
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** Drop zero factors and total the rest (in insertion order, like Python's sum over a dict). */
function finish(c: string, factors: Record<string, number>, evidence: Evidence[]): Suggestion {
  const kept: Record<string, number> = {}
  for (const [k, v] of Object.entries(factors)) if (v) kept[k] = v + 0
  return { slug: c, score: round2(sum(Object.values(kept))), factors: kept, evidence }
}

function meta(c: string, data: GameData, presenceWeight: number, formatWeight: number, factors: Record<string, number>, evidence: Evidence[]) {
  const hero = data.heroes.get(c)!
  factors.meta = round2(WEIGHTS.win_rate * (hero.win_rate - 50) + presenceWeight * formatWeight * presence(data, c))
  evidence.push({ type: 'meta', win_rate: hero.win_rate, pro_presence: round2(presence(data, c)), pro_games: data.proGames })
}

export function scorePick(state: DraftState, side: Side, c: string, data: GameData): Suggestion {
  const allies = heroes(state, side, 'pick')
  const enemies = heroes(state, other(side), 'pick')
  const factors: Record<string, number> = {}
  const evidence: Evidence[] = []

  let edges = enemies.filter((e) => edge(data, c, e)).map((e) => [e, edge(data, c, e)] as const)
  factors.counters = round2(WEIGHTS.counters * sum(edges.map(([, x]) => x)))
  for (const [e, x] of edges) evidence.push({ type: 'counters', hero: e, edge_pp: x })

  edges = enemies.filter((e) => edge(data, e, c)).map((e) => [e, edge(data, e, c)] as const)
  factors.countered = round2(-WEIGHTS.countered * sum(edges.map(([, x]) => x)))
  for (const [e, x] of edges) evidence.push({ type: 'countered_by', hero: e, edge_pp: x })

  if (remaining(state, other(side), 'pick') > 0) {
    const gone = taken(state)
    let best: string | null = null
    for (const h of data.heroes.keys()) {
      if (gone.has(h) || h === c) continue
      if (best === null || edge(data, h, c) > edge(data, best, c)) best = h // first max wins, like Python's max()
    }
    if (best && edge(data, best, c)) {
      factors.exposure = round2(-WEIGHTS.exposure * edge(data, best, c))
      evidence.push({ type: 'open_counter', hero: best, edge_pp: edge(data, best, c) })
    }
  }

  if (fillsLane(allies, c, data)) {
    factors.lane = WEIGHTS.lane_fill
    evidence.push({ type: 'fills_lane', lanes: [...data.heroes.get(c)!.lanes] })
  } else {
    factors.lane = WEIGHTS.lane_duplicate
    evidence.push({ type: 'lane_taken', lanes: [...data.heroes.get(c)!.lanes] })
  }

  const duos = allies.map((a) => [a, ...duo(data, c, a)] as const).filter(([, games]) => games >= MIN_SYNERGY_GAMES)
  if (duos.length) {
    factors.synergy = round2(WEIGHTS.synergy * formatOf(state).synergy_weight * sum(duos.map(([, games, wins]) => (100 * wins) / games - 50)))
    for (const [a, games, wins] of duos) evidence.push({ type: 'synergy', hero: a, games, wins })
  }

  meta(c, data, WEIGHTS.pro_presence_pick, formatOf(state).pro_weight, factors, evidence)
  return finish(c, factors, evidence)
}

export function scoreBan(state: DraftState, side: Side, c: string, data: GameData): Suggestion {
  const allies = heroes(state, side, 'pick')
  const enemies = heroes(state, other(side), 'pick')
  const factors: Record<string, number> = {}
  const evidence: Evidence[] = []

  const edges = allies.filter((a) => edge(data, c, a)).map((a) => [a, edge(data, c, a)] as const)
  factors.threat = round2(WEIGHTS.threat * sum(edges.map(([, x]) => x)))
  for (const [a, x] of edges) evidence.push({ type: 'threatens', hero: a, edge_pp: x })

  if (enemies.length && fillsLane(enemies, c, data)) {
    factors.enemy_lane = WEIGHTS.enemy_lane
    evidence.push({ type: 'enemy_needs_lane', lanes: [...data.heroes.get(c)!.lanes] })
  }

  // a ban denies the enemy, so it uses how much the enemy drafts by the pro meta
  meta(c, data, WEIGHTS.pro_presence_ban, formatOf(state).enemy_pro_weight, factors, evidence)
  return finish(c, factors, evidence)
}

/** Top-n suggestions for whoever acts at the current step ([] if the draft is over). */
export const LANES = ['EXP', 'Jungle', 'Mid', 'Gold', 'Roam'] as const

/**
 * Top-n suggestions for whoever acts at the current step ([] if the draft is over).
 * lane: one of LANES to rank only heroes who can play it, or null for every hero.
 */
export function suggest(state: DraftState, data: GameData, n = 5, lane: string | null = null): Suggestion[] {
  if (lane !== null && !(LANES as readonly string[]).includes(lane)) {
    throw new Error(`unknown lane '${lane}'; expected one of ${LANES.join(', ')}`)
  }
  const step = currentStep(state)
  if (!step) return []
  const score = step.action === 'pick' ? scorePick : scoreBan
  const gone = taken(state)
  const ranked = [...data.heroes.keys()]
    .filter((h) => !gone.has(h) && (lane === null || data.heroes.get(h)!.lanes.includes(lane)))
    .map((c) => score(state, step.side, c, data))
  // Higher score first; slug breaks ties (code-point order, like Python) -> deterministic.
  ranked.sort((a, b) => b.score - a.score || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
  return ranked.slice(0, n)
}
