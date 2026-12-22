// Turn the engine's evidence into short lines for the UI (mirrors backend/llm/saki.py).
import type { Evidence, Suggestion } from './api'

export type NameOf = (slug: string) => string

const pp = (n: number | undefined) => (n ?? 0).toFixed(1)

export function evidenceLine(e: Evidence, name: NameOf): string | null {
  switch (e.type) {
    case 'counters':
      return `counters ${name(e.hero!)} +${pp(e.edge_pp)}`
    case 'countered_by':
      return `countered by ${name(e.hero!)} −${pp(e.edge_pp)}`
    case 'open_counter':
      return `${name(e.hero!)} still open (+${pp(e.edge_pp)} vs it)`
    case 'fills_lane':
      return `fills ${e.lanes!.join('/')}`
    case 'lane_taken':
      return `${e.lanes!.join('/')} already covered`
    case 'threatens':
      return `would counter our ${name(e.hero!)} +${pp(e.edge_pp)}`
    case 'synergy':
      return `with ${name(e.hero!)} ${e.wins}-${e.games! - e.wins!} in ${e.source ?? 'MPL'}`
    case 'enemy_needs_lane':
      return `enemy still needs ${e.lanes!.join('/')}`
    default:
      return null // meta is shown separately
  }
}

/** One-line headline for Saki's card, built only from engine facts. */
export function headline(s: Suggestion, action: 'ban' | 'pick', name: NameOf): { verb: string; fact: string } {
  const strongest = (type: string) =>
    s.evidence.filter((e) => e.type === type).sort((a, b) => (b.edge_pp ?? 0) - (a.edge_pp ?? 0))[0]
  if (action === 'pick') {
    const c = strongest('counters')
    const lane = s.evidence.find((e) => e.type === 'fills_lane')
    const parts = []
    if (c) parts.push(`counters ${name(c.hero!)} by +${pp(c.edge_pp)}pp`)
    if (lane) parts.push(`takes ${lane.lanes![0]}`)
    return { verb: 'Lock in', fact: parts.join(' and ') || 'is the strongest open pick' }
  }
  const t = strongest('threatens')
  if (t) return { verb: 'Ban', fact: `it beats our ${name(t.hero!)} by +${pp(t.edge_pp)}pp` }
  const meta = s.evidence.find((e) => e.type === 'meta')
  return {
    verb: 'Ban',
    fact: meta ? `${meta.win_rate?.toFixed(1)}% ranked win rate, in ${Math.round((meta.pro_presence ?? 0) * 100)}% of ${meta.source ?? 'MPL'} drafts` : 'top threat right now',
  }
}

/** Points on each side of zero, for the gain/risk bar. */
export function splitFactors(s: Suggestion): { gains: [string, number][]; risks: [string, number][] } {
  const entries = Object.entries(s.factors)
  return {
    gains: entries.filter(([, v]) => v > 0),
    risks: entries.filter(([, v]) => v < 0).map(([k, v]) => [k, -v] as [string, number]),
  }
}
