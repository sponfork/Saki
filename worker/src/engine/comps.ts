/**
 * Team comps: what kind of team five heroes make, and which kind beats which. Port of
 * backend/engine/comps.py (read its docstring for the rules); the parity test checks both
 * give the same numbers.
 */
import { round2 } from './pyround'

export type Comp = 'engage' | 'poke' | 'split' | 'catch' | 'protect'
export type Team = string[][] // the tags of each hero on a team

// The first need of each comp counts twice.
export const NEEDS: Record<Comp, string[]> = {
  engage: ['initiator', 'long_cc', 'aoe', 'burst'],
  poke: ['range', 'spam', 'mobile', 'early'],
  split: ['mobile', 'duelist', 'flanker', 'objective'],
  catch: ['long_cc', 'burst', 'mobile'],
  protect: ['scaling', 'peel', 'frontline'],
}
export const COMPS = Object.keys(NEEDS) as Comp[]

// How strongly one comp beats another. 2 = big advantage, 1 = slight.
const BEATS: Record<Comp, Partial<Record<Comp, number>>> = {
  engage: { split: 2, poke: 1 },
  poke: { protect: 2, catch: 1 },
  split: { poke: 2, protect: 1 },
  catch: { engage: 2, split: 1 },
  protect: { catch: 2, engage: 1 },
}
const MIN_PICKS = 2
const CLEAR_LEAD = 0.1

/** +2/+1 if comp a beats comp b, -2/-1 if it loses, 0 for the same comp. */
export const advantage = (a: Comp, b: Comp) => (BEATS[a][b] ?? 0) - (BEATS[b][a] ?? 0)

export function heroFit(tags: string[], comp: Comp): number {
  const needs = NEEDS[comp]
  const points = needs.filter((t) => tags.includes(t)).length + (tags.includes(needs[0]) ? 1 : 0)
  return points / (needs.length + 1)
}

/** The comp's needs that nobody on the team covers. */
export const missing = (team: Team, comp: Comp) => NEEDS[comp].filter((t) => !team.some((tags) => tags.includes(t)))

/** How much a hero with these tags adds to the comp: its fit against a typical hero, and new needs covered. */
export function gain(team: Team, tags: string[], comp: Comp, typical: Record<Comp, number>): number {
  const needs = NEEDS[comp]
  const fresh = missing(team, comp).filter((t) => tags.includes(t))
  const covers = (fresh.length + (fresh.includes(needs[0]) ? 1 : 0)) / (needs.length + 1)
  return 0.5 * (heroFit(tags, comp) - typical[comp]) + 0.5 * covers
}

const byComp = (f: (c: Comp) => number) => Object.fromEntries(COMPS.map((c) => [c, f(c)])) as Record<Comp, number>

/** How much the team looks like each comp (adds up to 1). All equal when nothing is known. */
export function shares(team: Team, typical: Record<Comp, number>): Record<Comp, number> {
  const cubes = byComp((c) => {
    if (!team.length || !typical[c]) return 0
    const x = team.reduce((sum, tags) => sum + heroFit(tags, c), 0) / team.length / typical[c]
    return x * x * x
  })
  const total = COMPS.reduce((sum, c) => sum + cubes[c], 0)
  return byComp((c) => (total ? cubes[c] / total : 1 / COMPS.length))
}

/** The comp with the highest value (ties: the first in COMPS). */
export const best = (values: Record<Comp, number>) => COMPS.reduce((a, b) => (values[b] > values[a] ? b : a))

/** Expected advantage between two shares: -2 (they beat us) to +2 (we beat them). */
export function wheel(ours: Record<Comp, number>, theirs: Record<Comp, number>): number {
  let total = 0
  for (const a of COMPS) for (const b of COMPS) total += ours[a] * theirs[b] * advantage(a, b)
  return total
}

/** The team's comp, or null while it's too early or too close to call. */
export function named(team: Team, typical: Record<Comp, number>): Comp | null {
  if (team.length < MIN_PICKS) return null
  const s = shares(team, typical)
  const [top, second] = Object.values(s).sort((a, b) => b - a)
  return top - second >= CLEAR_LEAD ? best(s) : null
}

export interface CompReport { name: Comp | null; shares: Record<Comp, number>; missing: string[] }

/** What the UI shows for one side: its comp (null = still open), the shares, what's missing. */
export function report(team: Team, typical: Record<Comp, number>): CompReport {
  const name = named(team, typical)
  const s = shares(team, typical)
  return { name, shares: byComp((c) => round2(s[c])), missing: name ? missing(team, name) : [] }
}
