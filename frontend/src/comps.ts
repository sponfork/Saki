// Words for the engine's team comps (backend/engine/comps.py). The engine decides; this only phrases it.
import type { CompReport, Matchup } from './api'

/** What each hero tag means in a sentence like "adds burst" or "missing burst". */
const TAG_WORDS: Record<string, string> = {
  initiator: 'an initiator', long_cc: 'long CC', aoe: 'AoE', burst: 'burst', range: 'range',
  spam: 'short cooldowns', mobile: 'mobility', early: 'early power', duelist: 'a duelist',
  flanker: 'a flanker', objective: 'objective control', scaling: 'a late-game carry',
  peel: 'peel', frontline: 'a frontline',
}

export const tagList = (tags: string[]) => tags.map((t) => TAG_WORDS[t] ?? t).join(', ')
export const compTitle = (comp: string) => comp[0].toUpperCase() + comp.slice(1)
/** "a Catch", "an Engage" */
export const aComp = (comp: string) => `${/^[aeiou]/.test(comp) ? 'an' : 'a'} ${compTitle(comp)}`

/** One side's comp: a short title and what it still needs. */
export function compLine(c: CompReport): { title: string; text: string } {
  if (c.name) {
    const share = `Looks ${Math.round(c.shares[c.name] * 100)}% ${compTitle(c.name)}`
    return { title: `${compTitle(c.name)} comp`, text: `${share}, ${c.missing.length ? `missing ${tagList(c.missing)}` : 'nothing missing'}.` }
  }
  return { title: 'Comp still open', text: 'No clear plan to read yet.' }
}

/** Which comp has the edge on the wheel, or null until both are named. */
export function compEdgeLine(m: Matchup): string | null {
  const { blue, red } = { blue: m.blue.comp.name, red: m.red.comp.name }
  if (m.comp_edge === null || !blue || !red) return null
  if (m.comp_edge === 0) return `Both sides are building ${compTitle(blue)}: no comp advantage.`
  const [winner, loser] = m.comp_edge > 0 ? [blue, red] : [red, blue]
  return `${compTitle(winner)} has a ${Math.abs(m.comp_edge) === 2 ? 'big' : 'slight'} advantage over ${compTitle(loser)}.`
}
