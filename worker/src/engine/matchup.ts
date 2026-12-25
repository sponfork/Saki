/**
 * Compare the two drafts: whose picks are stronger, and how each side should play.
 * Port of backend/engine/matchup.py (read its docstring for the rules); the parity
 * test checks both give the same numbers.
 */
import { advantage, report as compReport, type CompReport } from './comps'
import { edge, teamTags, type GameData } from './data'
import { heroes, other, type DraftState } from './draft'
import type { Side } from './formats'
import { round2 } from './pyround'
import { lanesCovered, teamLanes, WEIGHTS, type Evidence } from './scoring'

export const EVEN_MARGIN = 2.0 // points; closer than this and neither draft is clearly ahead
const PHASES = ['early', 'mid', 'late'] as const

export type Tip = Record<string, string | number | string[]>

export interface SideReport {
  score: number
  factors: Record<string, number>
  evidence: Evidence[]
  plan: Tip[]
  comp: CompReport
}

export interface Matchup {
  blue: SideReport
  red: SideReport
  margin: number // blue's score minus red's
  verdict: Side | 'even' | null // null until both sides have picked
  comp_edge: number | null // blue's advantage on the comp wheel (-2..2), null until both comps are named
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

function sideScore(picks: string[], enemies: string[], data: GameData) {
  const factors: Record<string, number> = {}
  const evidence: Evidence[] = []
  const hero = (h: string) => data.heroes.get(h)!

  const edges = picks.flatMap((a) => enemies.filter((e) => edge(data, a, e)).map((e) => [a, e, edge(data, a, e)] as const))
  factors.counters = round2(WEIGHTS.counters * sum(edges.map(([, , x]) => x)))
  for (const [a, e, x] of edges) evidence.push({ type: 'counters', hero: a, target: e, edge_pp: x })

  const missing = picks.length - lanesCovered(teamLanes(picks, data))
  factors.lane = WEIGHTS.lane_duplicate * missing
  if (missing) evidence.push({ type: 'lane_clash', picks_without_lane: missing })

  factors.meta = round2(WEIGHTS.win_rate * sum(picks.map((h) => hero(h).win_rate - 50)))
  for (const h of picks) evidence.push({ type: 'win_rate', hero: h, win_rate: hero(h).win_rate })

  const kept: Record<string, number> = {}
  for (const [k, v] of Object.entries(factors)) if (v) kept[k] = v + 0
  return { score: round2(sum(Object.values(kept))), factors: kept, evidence }
}

/** Biggest edge an attacker has into a target (ties broken by slug), or null. */
function bestEdge(attackers: string[], targets: string[], data: GameData): [string, string, number] | null {
  const edges = attackers.flatMap((a) => targets.filter((e) => edge(data, a, e)).map((e) => [a, e, edge(data, a, e)] as [string, string, number]))
  const cmp = (s: string, t: string) => (s < t ? -1 : s > t ? 1 : 0)
  edges.sort((x, y) => y[2] - x[2] || cmp(x[0], y[0]) || cmp(x[1], y[1]))
  return edges[0] ?? null
}

function plan(picks: string[], enemies: string[], data: GameData): Tip[] {
  const tips: Tip[] = []
  const hero = (h: string) => data.heroes.get(h)!
  const byPhase = Object.fromEntries(PHASES.map((p) => [p, picks.filter((h) => hero(h).peak_phase === p)]))
  const top = Math.max(...PHASES.map((p) => byPhase[p].length))
  const leaders = PHASES.filter((p) => byPhase[p].length === top)
  if (top && leaders.length === 1) {
    const phase = leaders[0]
    tips.push({ type: 'timing', phase, heroes: byPhase[phase], enemies_weak: enemies.filter((e) => hero(e).weak_phase === phase) })
  }

  const best = bestEdge(picks, enemies, data)
  if (best) tips.push({ type: 'key_matchup', hero: best[0], target: best[1], edge_pp: best[2] })
  const worst = bestEdge(enemies, picks, data)
  if (worst) tips.push({ type: 'watch_out', hero: worst[0], target: worst[1], edge_pp: worst[2] })

  const having = (...roles: string[]) => picks.filter((h) => roles.some((r) => hero(h).roles.includes(r)))
  const [tanks, mages, assassins, marksmen] = [having('Tank'), having('Mage'), having('Assassin'), having('Marksman')]
  const guards = having('Tank', 'Support')
  if (tanks.length && mages.length) tips.push({ type: 'teamfight', heroes: [...tanks, ...mages.filter((h) => !tanks.includes(h))] })
  if (assassins.length >= 2) tips.push({ type: 'pickoff', heroes: assassins })
  if (marksmen.length && guards.length) tips.push({ type: 'protect_carry', heroes: marksmen, guards })
  if (picks.length >= 3 && !guards.length) tips.push({ type: 'no_frontline', heroes: [] })
  return tips
}

export function matchup(state: DraftState, data: GameData): Matchup {
  const report = (side: Side): SideReport => {
    const picks = heroes(state, side, 'pick')
    const enemies = heroes(state, other(side), 'pick')
    return { ...sideScore(picks, enemies, data), plan: plan(picks, enemies, data), comp: compReport(teamTags(data, picks), data.typicalFit) }
  }
  const blue = report('blue')
  const red = report('red')
  const margin = round2(blue.score - red.score)
  let verdict: Matchup['verdict']
  if (!(heroes(state, 'blue', 'pick').length && heroes(state, 'red', 'pick').length)) verdict = null
  else if (Math.abs(margin) < EVEN_MARGIN) verdict = 'even'
  else verdict = margin > 0 ? 'blue' : 'red'
  const comp_edge = blue.comp.name && red.comp.name ? advantage(blue.comp.name, red.comp.name) : null
  return { blue, red, margin, verdict, comp_edge }
}
