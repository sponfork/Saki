import { describe, expect, it } from 'vitest'
import { buildGameData } from '../src/engine/data'
import { apply, currentStep, DraftError, heroes, newDraft, SKIP, taken } from '../src/engine/draft'
import { FORMATS } from '../src/engine/formats'
import { round2, roundHalfEven, pyFloat } from '../src/engine/pyround'
import { lanesCovered, scorePick, suggest } from '../src/engine/scoring'
import { unknownNumbers } from '../src/llm/saki'

const hero = (slug: string, lanes: string[], counteredBy: [string, number][] = []) => ({
  slug, name: slug[0].toUpperCase() + slug.slice(1), roles: ['Fighter'], lanes, win_rate: 50,
  countered_by: counteredBy.map(([s, e]) => ({ slug: s, edge_pp: e })), strong_against: [],
})
// "killer" beats "target" by 4pp. "blocker" shares Jungle with "jungler".
const toy = buildGameData({ heroes: [
  hero('target', ['Mid'], [['killer', 4]]), hero('killer', ['EXP']), hero('jungler', ['Jungle']),
  hero('blocker', ['Jungle']), hero('gold', ['Gold']), hero('roam', ['Roam']), hero('flex', ['EXP', 'Roam']),
] } as never)

describe('python-compatible numbers', () => {
  it('rounds like Python', () => {
    expect(round2(0.125)).toBe(0.12) // exact tie -> even
    expect(round2(0.375)).toBe(0.38)
    expect(round2(-0.125)).toBe(-0.12)
    expect(round2(2.675)).toBe(2.67) // stored as 2.67499999...
    expect(round2(-0.001)).toBe(0) // no -0
    expect(roundHalfEven(2.5)).toBe(2)
    expect(roundHalfEven(3.5)).toBe(4)
    expect(pyFloat(2)).toBe('2.0')
    expect(pyFloat(2.5)).toBe('2.5')
  })
})

describe('draft state', () => {
  it('has the MPL turn order', () => {
    expect(FORMATS.mpl.steps.map((s) => s.side[0] + s.action[0]).join(' '))
      .toBe('bb rb bb rb bb rb bp rp rp bp bp rp rb bb rb bb rp bp bp rp')
  })

  it('ranked 5-stack keeps the ranked order with split pro weights', () => {
    expect(FORMATS.ranked_stack.steps).toEqual(FORMATS.ranked.steps)
    expect([FORMATS.ranked_stack.pro_weight, FORMATS.ranked_stack.enemy_pro_weight]).toEqual([1.0, 0.25])
    expect(FORMATS.mpl.enemy_pro_weight).toBe(FORMATS.mpl.pro_weight)
    expect(FORMATS.ranked.enemy_pro_weight).toBe(FORMATS.ranked.pro_weight)
  })

  it('applies moves and rejects illegal ones', () => {
    const s = apply(newDraft('mpl'), 'target', toy)
    expect(currentStep(s)!.side).toBe('red')
    expect(heroes(s, 'blue', 'ban')).toEqual(['target'])
    expect(() => apply(s, 'target', toy)).toThrow(DraftError)
    expect(() => apply(s, 'nobody', toy)).toThrow(DraftError)
    expect(() => newDraft('nonsense')).toThrow(DraftError)
  })

  it('skips bans but not picks', () => {
    let s = newDraft('mpl')
    for (let i = 0; i < 6; i++) s = apply(s, SKIP, toy)
    expect(currentStep(s)!.action).toBe('pick')
    expect(taken(s).size).toBe(0)
    expect(() => apply(s, SKIP, toy)).toThrow(DraftError)
  })
})

describe('scoring', () => {
  it('drops lanes pros never play, when picks are in lane order', () => {
    const json = { heroes: [hero('flex', ['Jungle', 'EXP']), hero('rare', ['Jungle', 'EXP']), ...['a', 'b', 'c', 'd'].map((x) => hero(x, ['Gold']))] }
    const game = (jungler: string) => ({ winner: 'blue', blue: { picks: ['a', jungler, 'b', 'c', 'd'], bans: [] }, red: { picks: [], bans: [] } })
    const games = [...Array(10).fill(game('flex')), ...Array(9).fill(game('rare'))]
    const lanes = (pro: object, slug: string) => buildGameData(json as never, pro as never).heroes.get(slug)!.lanes
    expect(lanes({ picks_in_lane_order: true, games }, 'flex')).toEqual(['Jungle'])
    expect(lanes({ picks_in_lane_order: true, games }, 'rare')).toEqual(['Jungle', 'EXP']) // 9 picks: too few to say
    expect(lanes({ picks_in_lane_order: true, games }, 'a')).toEqual(['Gold']) // never seen in a listed lane: keep the list
    expect(lanes({ games }, 'flex')).toEqual(['Jungle', 'EXP'])
  })

  it('counts lanes with flex heroes', () => {
    expect(lanesCovered([['EXP', 'Roam'], ['EXP']])).toBe(2)
  })

  it('factors add up to the score', () => {
    let s = newDraft('mpl')
    for (let i = 0; i < 6; i++) s = apply(s, SKIP, toy)
    s = apply(s, 'target', toy) // blue picks target; red to pick
    const killer = scorePick(s, 'red', 'killer', toy)
    expect(killer.factors.counters).toBe(4)
    expect(Object.values(killer.factors).reduce((a, b) => a + b, 0)).toBeCloseTo(killer.score, 5)
  })

  it('filters by lane without changing scores', () => {
    const s = newDraft('mpl')
    expect(new Set(suggest(s, toy, 10, 'EXP').map((x) => x.slug))).toEqual(new Set(['killer', 'flex']))
    const every = new Map(suggest(s, toy, 10).map((x) => [x.slug, x.score]))
    for (const x of suggest(s, toy, 10, 'Jungle')) expect(x.score).toBe(every.get(x.slug))
    expect(() => suggest(s, toy, 5, 'Top')).toThrow()
  })
})

describe('number guard', () => {
  it('flags only numbers missing from the fact sheet', () => {
    const sheet = 'Alice (score 4.75): counters Aulus (+2.7pp); ranked win rate 50.2%'
    expect(unknownNumbers('Alice gives +2.7pp and 50.2%, top 2 picks', sheet)).toEqual([])
    expect(unknownNumbers('Alice gives +9.9pp', sheet)).toEqual(['9.9'])
  })
})
