/**
 * Rank candidate heroes for the current draft step. Port of backend/engine/scoring.py:
 * same WEIGHTS, same factors, same evidence, same numbers (see test/parity.test.ts).
 * Read the docstring in scoring.py for what each factor means.
 */
import * as comps from './comps'
import { duo, edge, presence, teamTags, type GameData } from './data'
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
  plan: 8.0,
  wheel: 3.0,
  flex: 0.4,
  enemy_plan: 4.0,
  untested: -6.0,
}

// See scoring.py for what these mean.
const PLAN_RAMP = [0.1, 0.5, 1.0]
const ENEMY_RAMP = [0.0, 1 / 3, 2 / 3, 1.0]
const FLEX_FIT = 0.5
const FLEX_PICKS = 2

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

/** The lanes each picked hero can take: the ones pros use if the whole team fits, else every lane they have. */
export function teamLanes(team: string[], data: GameData): string[][] {
  const options = team.map((h) => data.heroes.get(h)!.lanes)
  return lanesCovered(options) === team.length ? options : team.map((h) => data.heroes.get(h)!.all_lanes)
}

/** The candidate's lanes that the team still needs. Empty = picking it is a lane conflict. */
function openLanes(team: string[], candidate: string, data: GameData): string[] {
  const options = teamLanes(team, data)
  const covered = lanesCovered(options)
  return data.heroes.get(candidate)!.lanes.filter((l) => lanesCovered([...options, [l]]) > covered)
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
  evidence.push({ type: 'meta', win_rate: hero.win_rate, pro_presence: round2(presence(data, c)), pro_games: data.proGames, source: data.proLabel })
}

const ramp = (steps: number[], picks: number) => steps[Math.min(picks, steps.length - 1)]

/** [the comp the team looks most like, how much c adds to it, the missing needs c brings]. */
function completes(team: string[], c: string, data: GameData): [comps.Comp, number, string[]] {
  const before = teamTags(data, team)
  const tags = data.heroes.get(c)!.tags
  const comp = comps.best(comps.shares(before.length ? before : [tags], data.typicalFit))
  const adds = comps.missing(before, comp).filter((t) => tags.includes(t))
  return [comp, comps.gain(before, tags, comp, data.typicalFit), adds]
}

/** [change in our wheel advantage if we pick c, the comp pair behind most of it]. */
function wheelChange(allies: string[], enemies: string[], c: string, data: GameData): [number, Evidence | null] {
  const typical = data.typicalFit
  const theirs = comps.shares(teamTags(data, enemies), typical)
  const before = comps.shares(teamTags(data, allies), typical)
  const after = comps.shares(teamTags(data, [...allies, c]), typical)
  const change = comps.wheel(after, theirs) - comps.wheel(before, theirs)
  const enemy = comps.best(theirs)
  const moves = {} as Record<comps.Comp, number>
  const towards = {} as Record<comps.Comp, number>
  for (const a of comps.COMPS) {
    moves[a] = (after[a] - before[a]) * comps.advantage(a, enemy) * (change > 0 ? 1 : -1)
    towards[a] = after[a] > before[a] ? moves[a] : 0
  }
  const comp = comps.best(Math.max(...Object.values(towards)) > 0 ? towards : moves)
  if (moves[comp] <= 0) return [change, null]
  return [change, { type: 'wheel', comp, enemy_comp: enemy, advantage: comps.advantage(comp, enemy), move: after[comp] > before[comp] ? 'towards' : 'away' }]
}

function compFactors(allies: string[], enemies: string[], c: string, weight: number, data: GameData, factors: Record<string, number>, evidence: Evidence[]) {
  const tags = data.heroes.get(c)!.tags
  if (!tags.length) return
  const [comp, gain, adds] = completes(allies, c, data)
  factors.plan = round2(WEIGHTS.plan * weight * ramp(PLAN_RAMP, allies.length) * gain)
  if (factors.plan) evidence.push({ type: 'plan', comp, adds, fits: gain > 0 ? 'yes' : 'no' })

  if (enemies.length) {
    const [change, why] = wheelChange(allies, enemies, c, data)
    const points = round2(WEIGHTS.wheel * weight * ramp(ENEMY_RAMP, enemies.length) * change)
    if (points && why) {
      factors.wheel = points
      evidence.push(why)
    }
  }

  if (allies.length < FLEX_PICKS) {
    const fits = comps.COMPS.filter((x) => comps.heroFit(tags, x) >= FLEX_FIT)
    if (fits.length > 1) {
      factors.flex = round2(WEIGHTS.flex * weight * (fits.length - 1))
      evidence.push({ type: 'flex', comps: fits })
    }
  }
}

function untested(c: string, data: GameData, weight: number, below: number, factors: Record<string, number>, evidence: Evidence[]) {
  const seen = data.seen.get(c) ?? 0
  if (!weight || !data.seenGames || seen >= below) return
  factors.untested = round2(WEIGHTS.untested * weight * (1 - seen / below))
  evidence.push({ type: 'untested', seen, games: data.seenGames })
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

  const open = openLanes(allies, c, data)
  if (open.length) {
    factors.lane = WEIGHTS.lane_fill
    evidence.push({ type: 'fills_lane', lanes: open })
  } else {
    factors.lane = WEIGHTS.lane_duplicate
    evidence.push({ type: 'lane_taken', lanes: [...data.heroes.get(c)!.lanes] })
  }

  const duos = allies.map((a) => [a, ...duo(data, c, a)] as const).filter(([, games]) => games >= formatOf(state).min_synergy_games)
  if (duos.length) {
    factors.synergy = round2(WEIGHTS.synergy * formatOf(state).synergy_weight * sum(duos.map(([, games, wins]) => (100 * wins) / games - 50)))
    for (const [a, games, wins] of duos) evidence.push({ type: 'synergy', hero: a, games, wins, source: data.proLabel })
  }

  compFactors(allies, enemies, c, formatOf(state).comp_weight, data, factors, evidence)

  meta(c, data, WEIGHTS.pro_presence_pick, formatOf(state).pro_weight, factors, evidence)
  untested(c, data, formatOf(state).untested_weight, formatOf(state).untested_below, factors, evidence)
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

  const open = enemies.length ? openLanes(enemies, c, data) : []
  if (open.length) {
    factors.enemy_lane = WEIGHTS.enemy_lane
    evidence.push({ type: 'enemy_needs_lane', lanes: open })
  }

  if (enemies.length && data.heroes.get(c)!.tags.length) {
    const [comp, gain, adds] = completes(enemies, c, data)
    const points = round2(WEIGHTS.enemy_plan * formatOf(state).comp_weight * ramp(ENEMY_RAMP, enemies.length) * gain)
    if (points > 0) { // a hero that doesn't fit their comp is no reason to skip a ban
      factors.enemy_plan = points
      evidence.push({ type: 'enemy_plan', comp, adds })
    }
  }

  // a ban denies the enemy, so it uses how much the enemy drafts by the pro meta
  meta(c, data, WEIGHTS.pro_presence_ban, formatOf(state).enemy_pro_weight, factors, evidence)
  untested(c, data, formatOf(state).enemy_untested_weight, formatOf(state).untested_below, factors, evidence)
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
  // Never offer a lane conflict while something else fits, or a ban the enemy has no lane for.
  // With a lane filter the user asked for that lane.
  let fitting: Suggestion[] = []
  if (lane === null) {
    if (step.action === 'pick') fitting = ranked.filter((s) => s.factors.lane > 0)
    else if (heroes(state, other(step.side), 'pick').length) fitting = ranked.filter((s) => 'enemy_lane' in s.factors)
  }
  return (fitting.length ? fitting : ranked).slice(0, n)
}
