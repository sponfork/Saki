// Words for the engine's draft matchup (backend/engine/matchup.py). Facts only come from
// the engine's tips; this file just phrases them.
import type { Matchup, Tip } from './api'
import type { NameOf } from './evidence'

const pp = (n: number | undefined) => (n ?? 0).toFixed(1)
const list = (slugs: string[] | undefined, name: NameOf) => {
  const names = (slugs ?? []).map(name)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? ''
}

const TIMING: Record<string, [string, string]> = {
  early: ['Play fast', 'so force fights and objectives early'],
  mid: ['Spike mid game', 'so group up for mid-game objectives'],
  late: ['Scale up', 'so farm safely and avoid risky early fights'],
}

/** One game-plan tip as a short title and a line of text. */
export function tipLine(t: Tip, name: NameOf): { title: string; text: string } | null {
  switch (t.type) {
    case 'timing': {
      const [title, advice] = TIMING[t.phase!] ?? ['Timing', '']
      const many = (t.heroes?.length ?? 0) > 1
      let text = `${list(t.heroes, name)} ${many ? 'peak' : 'peaks'} ${t.phase === 'mid' ? 'mid game' : t.phase}, ${advice}.`
      if (t.enemies_weak?.length) text += ` ${list(t.enemies_weak, name)} ${t.enemies_weak.length > 1 ? 'are' : 'is'} weak then.`
      return { title, text }
    }
    case 'key_matchup':
      return { title: `Hunt ${name(t.target!)}`, text: `${name(t.hero!)} counters ${name(t.target!)} (+${pp(t.edge_pp)} pp).` }
    case 'watch_out':
      return { title: `Watch ${name(t.hero!)}`, text: `${name(t.hero!)} counters your ${name(t.target!)} (+${pp(t.edge_pp)} pp).` }
    case 'teamfight':
      return { title: 'Teamfight', text: `${list(t.heroes, name)} give you a Tank + Mage core: group up and fight as five.` }
    case 'pickoff':
      return { title: 'Pick-offs', text: `${list(t.heroes, name)} are Assassins: catch enemies who walk alone.` }
    case 'protect_carry':
      return { title: `Protect ${list(t.heroes, name)}`, text: `Keep ${list(t.guards, name)} close to your Marksman.` }
    case 'no_frontline':
      return { title: 'No frontline', text: 'No Tank or Support picked: avoid long head-on fights.' }
    default:
      return null
  }
}

export const FACTOR_LABELS: Record<string, string> = { counters: 'counter edges', lane: 'lane clashes', meta: 'win rate' }

/** Headline for the matchup panel. */
export function verdictLine(m: Matchup): string {
  if (m.verdict === null) return 'Waiting for both sides to pick.'
  if (m.verdict === 'even') return 'Even drafts: neither side is clearly ahead.'
  return `${m.verdict.toUpperCase()} has the stronger draft (+${Math.abs(m.margin).toFixed(1)}).`
}
