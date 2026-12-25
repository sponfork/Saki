import { describe, expect, it } from 'vitest'
import type { DraftFormat, Side, Suggestion } from './api'
import { banPhaseEnd, heroesFor, phases, pickRun, SKIP, slotCount } from './draft'
import { compEdgeLine, compLine } from './comps'
import { evidenceLine, headline, splitFactors } from './evidence'
import { tipLine, verdictLine } from './matchup'
import { assignLanes } from './lanes'

const mpl: DraftFormat = {
  id: 'mpl', name: 'Tournament (MPL)', short: 'TOURNAMENT', test: false, description: '',
  steps: 'bb rb bb rb bb rb bp rp rp bp bp rp rb bb rb bb rp bp bp rp'.split(' ').map((c, index) => ({
    index, side: (c[0] === 'b' ? 'blue' : 'red') as Side, action: c[1] === 'b' ? 'ban' : 'pick', simultaneous: false,
  })),
}

describe('draft helpers', () => {
  it('derives picks and bans from choices', () => {
    const choices = ['masha', 'freya', 'marcel', 'kalea', 'paquito', 'fanny', 'aulus']
    expect(heroesFor(mpl, choices, 'blue', 'ban')).toEqual(['masha', 'marcel', 'paquito'])
    expect(heroesFor(mpl, choices, 'blue', 'pick')).toEqual(['aulus'])
    expect(heroesFor(mpl, choices, 'red', 'pick')).toEqual([])
    expect(slotCount(mpl, 'red', 'ban')).toBe(5)
  })

  it('labels phases like the pasted MPL spec', () => {
    expect(phases(mpl).map((p) => p.label)).toEqual(['BAN · 3 EACH', 'PICK · 1-2-2-1', 'BAN · 2 EACH', 'PICK · 1-2-1'])
  })

  it('knows when a side picks twice in a row', () => {
    expect(pickRun(mpl, 7)).toEqual({ nth: 1, of: 2 }) // red's first of two
    expect(pickRun(mpl, 8)).toEqual({ nth: 2, of: 2 })
    expect(pickRun(mpl, 6)).toEqual({ nth: 1, of: 1 })
  })

  it('skips to the end of the current ban phase', () => {
    expect(banPhaseEnd(mpl, 0)).toBe(6)  // first bans -> first pick
    expect(banPhaseEnd(mpl, 4)).toBe(6)
    expect(banPhaseEnd(mpl, 13)).toBe(16) // second ban phase
    expect(banPhaseEnd(mpl, 6)).toBe(6)   // already picking: nothing to skip
  })

  it('keeps skipped bans in their slot', () => {
    expect(heroesFor(mpl, [SKIP, 'fanny', 'masha'], 'blue', 'ban')).toEqual([SKIP, 'masha'])
  })
})

describe('lane assignment', () => {
  it('moves a flex hero to the open lane', () => {
    const lanes = assignLanes([
      { slug: 'aulus', lanes: ['Jungle', 'EXP'] },
      { slug: 'fanny', lanes: ['Jungle'] },
    ])
    expect(lanes).toEqual({ Jungle: 'fanny', EXP: 'aulus' })
  })

  it('prefers a hero\'s first lane when nothing forces a move', () => {
    expect(assignLanes([{ slug: 'aulus', lanes: ['Jungle', 'EXP'] }])).toEqual({ Jungle: 'aulus' })
  })

  it('puts a hero outside the lanes pros use only when it has to', () => {
    const lukas = { slug: 'lukas', lanes: ['Jungle', 'EXP'] }
    const aulus = { slug: 'aulus', lanes: ['Jungle', 'EXP'], main: ['Jungle'] }
    expect(assignLanes([lukas, aulus])).toEqual({ Jungle: 'aulus', EXP: 'lukas' })
    expect(assignLanes([aulus, { slug: 'fanny', lanes: ['Jungle'] }])).toEqual({ Jungle: 'fanny', EXP: 'aulus' })
  })

  it('leaves the extra hero out when two share one lane', () => {
    const lanes = assignLanes([{ slug: 'a', lanes: ['Mid'] }, { slug: 'b', lanes: ['Mid'] }])
    expect(Object.keys(lanes)).toEqual(['Mid'])
  })
})

describe('evidence', () => {
  const alice: Suggestion = {
    slug: 'alice', name: 'Alice', score: 4.75,
    factors: { counters: 2.7, exposure: -2.3, lane: 3.0, meta: 1.35 },
    evidence: [
      { type: 'counters', hero: 'aulus', edge_pp: 2.7 },
      { type: 'open_counter', hero: 'angela', edge_pp: 4.6 },
      { type: 'fills_lane', lanes: ['EXP', 'Jungle'] },
    ],
  }
  const nameOf = (s: string) => s[0].toUpperCase() + s.slice(1)

  it('builds the headline only from engine facts', () => {
    expect(headline(alice, 'pick', nameOf)).toEqual({ verb: 'Lock in', fact: 'counters Aulus by +2.7pp and takes EXP' })
  })

  it('splits factors into gains and risks', () => {
    const { gains, risks } = splitFactors(alice)
    expect(gains.map(([k]) => k)).toEqual(['counters', 'lane', 'meta'])
    expect(risks).toEqual([['exposure', 2.3]])
  })
  it('writes a pro duo as its MPL record', () => {
    expect(evidenceLine({ type: 'synergy', hero: 'hirara', games: 12, wins: 8 }, nameOf)).toBe('with Hirara 8-4 in MPL')
    expect(evidenceLine({ type: 'synergy', hero: 'hirara', games: 5, wins: 4, source: 'S43 pro' }, nameOf)).toBe('with Hirara 4-1 in S43 pro')
  })
})

describe('matchup wording', () => {
  const nameOf = (s: string) => s[0].toUpperCase() + s.slice(1)
  const comp = (name: string | null, missing: string[] = []) => ({ name, shares: { [name ?? 'catch']: 0.456 }, missing })
  const side = { score: 0, factors: {}, evidence: [], plan: [], comp: comp(null) }

  it('phrases tips from the engine facts only', () => {
    expect(tipLine({ type: 'timing', phase: 'early', heroes: ['tank', 'mage'], enemies_weak: ['sin'] }, nameOf)).toEqual({
      title: 'Play fast', text: 'Tank and Mage peak early, so force fights and objectives early. Sin is weak then.',
    })
    expect(tipLine({ type: 'key_matchup', hero: 'ling', target: 'x', edge_pp: 3.5 }, nameOf))
      .toEqual({ title: 'Hunt X', text: 'Ling counters X (+3.5 pp).' })
    expect(tipLine({ type: 'protect_carry', heroes: ['layla'], guards: ['a', 'b', 'c'] }, nameOf)?.text)
      .toBe('Keep A, B and C close to your Marksman.')
    expect(tipLine({ type: 'something_new' }, nameOf)).toBeNull()
  })

  it('names comps, what they miss, and who has the edge', () => {
    expect(compLine(comp('catch', ['burst', 'long_cc']))).toEqual({ title: 'Catch comp', text: 'Looks 46% Catch, missing burst, long CC.' })
    expect(compLine(comp(null)).title).toBe('Comp still open')
    const m = (blue: string | null, red: string | null, comp_edge: number | null) =>
      compEdgeLine({ blue: { ...side, comp: comp(blue) }, red: { ...side, comp: comp(red) }, margin: 0, verdict: 'even', comp_edge })
    expect(m('catch', 'engage', 2)).toBe('Catch has a big advantage over Engage.')
    expect(m('engage', 'protect', -1)).toBe('Protect has a slight advantage over Engage.')
    expect(m('poke', 'poke', 0)).toBe('Both sides are building Poke: no comp advantage.')
    expect(m('catch', null, null)).toBeNull()
  })

  it('phrases the comp factors', () => {
    const line = (e: object) => evidenceLine({ type: '', ...e }, nameOf)
    expect(line({ type: 'plan', comp: 'engage', adds: ['burst'], fits: 'yes' })).toBe('adds burst for an Engage comp')
    expect(line({ type: 'plan', comp: 'catch', adds: [], fits: 'no' })).toBe("doesn't fit our Catch comp")
    expect(line({ type: 'wheel', comp: 'catch', enemy_comp: 'engage', advantage: 2, move: 'towards' })).toBe('more Catch, which beats their Engage')
    expect(line({ type: 'wheel', comp: 'split', enemy_comp: 'engage', advantage: -2, move: 'away' })).toBe('less Split, which loses to their Engage')
  })

  it('states the verdict', () => {
    expect(verdictLine({ blue: side, red: side, margin: 0, verdict: null, comp_edge: null })).toBe('Waiting for both sides to pick.')
    expect(verdictLine({ blue: side, red: side, margin: -8.63, verdict: 'red', comp_edge: null })).toBe('RED has the stronger draft (+8.6).')
  })
})
