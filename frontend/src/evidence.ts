// Turn the engine's evidence into short lines for the UI (mirrors backend/llm/saki.py).
import type { Evidence, Suggestion } from './api'
import { aComp, compTitle, tagList } from './comps'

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
    case 'plan':
      if (e.fits === 'no') return `doesn't fit our ${compTitle(e.comp!)} comp`
      return e.adds!.length ? `adds ${tagList(e.adds!)} for ${aComp(e.comp!)} comp` : `fits ${aComp(e.comp!)} comp`
    case 'enemy_plan':
      return `helps their ${compTitle(e.comp!)} comp`
    case 'wheel':
      return `${e.move === 'away' ? 'less' : 'more'} ${compTitle(e.comp!)}, which ${e.advantage! > 0 ? 'beats' : 'loses to'} their ${compTitle(e.enemy_comp!)}`
    case 'untested':
      return `rare in pro play (${e.seen} of ${e.games} games)`
    case 'flex':
      return `flexible: ${e.comps!.map(compTitle).join(', ')}`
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

/** Bar colour per factor. Anything negative is drawn as risk instead. */
export const FACTOR_CLASS: Record<string, string> = {
  counters: 'seg-counter', threat: 'seg-counter',
  lane: 'seg-lane', enemy_lane: 'seg-lane',
  meta: 'seg-meta',
  synergy: 'seg-synergy',
  plan: 'seg-comp', wheel: 'seg-comp', flex: 'seg-comp', enemy_plan: 'seg-comp',
}

const FACTOR_LABEL: Record<string, string> = {
  counters: 'Counters', countered: 'Countered', exposure: 'Exposure', lane: 'Lane',
  synergy: 'Pro duo', meta: 'Meta', threat: 'Threat', enemy_lane: 'Enemy lane',
  plan: 'Plan', wheel: 'Wheel', flex: 'Flex', enemy_plan: 'Enemy plan', untested: 'Untested',
}

export const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}`

/** Every factor with its sign, ready to print. They add up to the score. */
export const factorRows = (s: Suggestion) =>
  Object.entries(s.factors).map(([key, value]) => ({
    key, label: FACTOR_LABEL[key] ?? key, value: signed(value), className: value < 0 ? 'seg-risk' : FACTOR_CLASS[key] ?? 'seg-meta',
  }))

/** A sentence saying where one pick factor comes from, using only its evidence. */
export function explainFactor(s: Suggestion, key: string, name: NameOf): string {
  const of = (type: string) => s.evidence.filter((e) => e.type === type)
  const edges = (type: string, sign: string) => of(type).map((e) => `${name(e.hero!)} ${sign}${pp(e.edge_pp)} pp`).join(', ')
  switch (key) {
    case 'counters':
      return `${edges('counters', '+')} in Mythic ranked (mlbbhub).`
    case 'countered':
      return `${edges('countered_by', '−')} in Mythic ranked (mlbbhub).`
    case 'exposure': {
      const [e] = of('open_counter')
      return e ? `${name(e.hero!)} is still open and beats ${s.name} by ${pp(e.edge_pp)} pp. Half of that comes off.` : ''
    }
    case 'lane': {
      const [fills] = of('fills_lane')
      if (!fills) return 'Every lane this hero plays is already covered.'
      return `Plays ${fills.lanes!.join(' or ')}, which covers a lane the team still needs. That is a flat bonus.`
    }
    case 'plan':
    case 'wheel':
    case 'flex': {
      const [e] = of(key)
      const line = e && evidenceLine(e, name)
      return line ? `${line[0].toUpperCase()}${line.slice(1)}.` : ''
    }
    case 'untested': {
      const [e] = of('untested')
      return e ? `Pros picked or banned this hero ${e.seen} times in ${e.games} games. A good ranked counter isn't always a tournament pick.` : ''
    }
    case 'synergy':
      return `${of('synergy').map((e) => evidenceLine(e, name)).join(', ')}.`
    case 'meta': {
      const [e] = of('meta')
      return e ? `${e.win_rate?.toFixed(1)}% ranked win rate, in ${Math.round((e.pro_presence ?? 0) * 100)}% of ${e.pro_games} ${e.source ?? 'MPL'} games.` : ''
    }
    default:
      return ''
  }
}
