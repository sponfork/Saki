import { describe, expect, it } from 'vitest'
import formats from '../../backend/engine/formats.json'
import heroes from '../../data/heroes.json'
import pro from '../../data/pro_matches.json'
import { EXAMPLE, exampleScore, FORMAT_COUNT, HERO_COUNT, PRO_GAMES } from './home'

describe('homepage facts', () => {
  it('matches the committed pro data', () => {
    expect(pro.games.length).toBe(PRO_GAMES)
    expect(heroes.heroes.length).toBe(HERO_COUNT)
    expect(Object.values(formats).filter((f) => !('test' in f && f.test)).length).toBe(FORMAT_COUNT) // test modes aren't counted
  })

  it('example draft uses real heroes and a real MPL turn order', () => {
    const slugs = new Set(heroes.heroes.map((h) => h.slug))
    for (const s of [...EXAMPLE.blue, ...EXAMPLE.red, EXAMPLE.pick]) expect(slugs.has(s)).toBe(true)
    const mpl = formats.mpl
    expect(mpl.steps.length).toBe(EXAMPLE.total)
    expect(mpl.steps.slice(0, EXAMPLE.done.length).map((s) => s.side[0])).toEqual(EXAMPLE.done)
    expect(mpl.steps[EXAMPLE.done.length].side).toBe('blue') // blue is on the clock
  })

  it('example counter factor is Chou’s real edge into the red picks', () => {
    const pick = heroes.heroes.find((h) => h.slug === EXAMPLE.pick)!
    const edges = new Map(pick.strong_against.map((e) => [e.slug, e.edge_pp]))
    const countered = new Map(pick.countered_by.map((e) => [e.slug, e.edge_pp]))
    const sum = EXAMPLE.red.reduce((t, s) => t + (edges.get(s) ?? 0), 0)
    expect(sum).toBeCloseTo(EXAMPLE.factors.counter, 5)
    expect(EXAMPLE.red.every((s) => !countered.has(s))).toBe(true) // no hidden penalty
  })

  it('example factors add up to the score, with lane at its flat value', () => {
    expect(exampleScore()).toBe(6.9)
    expect(EXAMPLE.factors.lane).toBe(3.0)
  })
})
