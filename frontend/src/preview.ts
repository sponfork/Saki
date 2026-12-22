// "What if we picked this hero?": everything the board shows while a hero is being previewed.
// Pure functions only. The numbers are the engine's evidence or the hero's measured counters.
import type { Action, Evidence, HeroProfile } from './api'
import type { NameOf } from './evidence'

/**
 * Evidence for a hero outside the engine's top suggestions, looked up from the hero's own page data.
 * `ours` and `theirs` are the picks of the side on the clock and of the enemy.
 */
export function profileEvidence(p: HeroProfile, action: Action, ours: string[], theirs: string[]): Evidence[] {
  const against = (rows: HeroProfile['strong_against'], picks: string[], type: string): Evidence[] =>
    rows.filter((r) => picks.includes(r.slug)).map((r) => ({ type, hero: r.slug, edge_pp: r.edge_pp }))
  if (action === 'ban') return against(p.strong_against, ours, 'threatens')
  return [...against(p.strong_against, theirs, 'counters'), ...against(p.countered_by, theirs, 'countered_by')]
}

export interface EdgeChip {
  text: string // "+4.1" or "−2.0"
  good: boolean
  label: string // the same thing in words, for screen readers
}

/** Drafted hero -> the chip on its portrait while `name` is being previewed. */
export function edgeChips(evidence: Evidence[], name: string, nameOf: NameOf): Map<string, EdgeChip> {
  const chips = new Map<string, EdgeChip>()
  for (const e of evidence) {
    if (!e.hero || !e.edge_pp) continue
    const pp = e.edge_pp.toFixed(1)
    if (e.type === 'counters') chips.set(e.hero, { text: `+${pp}`, good: true, label: `${name} counters ${nameOf(e.hero)} by ${pp} points` })
    if (e.type === 'countered_by') chips.set(e.hero, { text: `−${pp}`, good: false, label: `${nameOf(e.hero)} counters ${name} by ${pp} points` })
    if (e.type === 'threatens') chips.set(e.hero, { text: `−${pp}`, good: false, label: `${name} would counter ${nameOf(e.hero)} by ${pp} points` })
  }
  return chips
}
