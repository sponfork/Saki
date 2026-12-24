import { describe, expect, it } from 'vitest'
import formats from '../../backend/engine/formats.json'
import heroes from '../../data/heroes.json'
import pro from '../../data/pro_matches.json'
import tags from '../../data/hero_tags.json'
import { buildGameData } from '../../worker/src/engine/data'
import { apply, currentStep, newDraft } from '../../worker/src/engine/draft'
import { suggest } from '../../worker/src/engine/scoring'
import { factorRows, explainFactor } from './evidence'
import { EXAMPLE, EXAMPLE_CHOICES, EXAMPLE_NAMES, EXAMPLE_PICKS, FORMAT_COUNT, HERO_COUNT, PRO_GAMES } from './home'

const nameOf = (s: string) => EXAMPLE_NAMES[s] ?? s

describe('homepage facts', () => {
  it('matches the committed pro data', () => {
    expect(pro.games.length).toBe(PRO_GAMES)
    expect(heroes.heroes.length).toBe(HERO_COUNT)
    expect(Object.values(formats).filter((f) => !('test' in f && f.test)).length).toBe(FORMAT_COUNT) // test modes aren't counted
  })

  it('example picks are exactly what the engine suggests', () => {
    const data = buildGameData(heroes, pro, tags)
    const state = EXAMPLE_CHOICES.reduce((s, c) => apply(s, c, data), newDraft(EXAMPLE.format))
    expect(currentStep(state)).toMatchObject({ side: 'blue', action: 'pick' })
    const { heroes: known } = data
    expect(suggest(state, data, 3).map((s) => ({ ...s, name: known.get(s.slug)!.name }))).toEqual(EXAMPLE_PICKS)
  })

  it('example card shows the same draft it hands to the board', () => {
    const steps = formats.mpl.steps.slice(0, EXAMPLE_CHOICES.length)
    const picks = (side: string) => EXAMPLE_CHOICES.filter((_, i) => steps[i].side === side && steps[i].action === 'pick')
    expect(picks('blue')).toEqual(EXAMPLE.blue)
    expect(picks('red')).toEqual(EXAMPLE.red)
    expect(steps.map((s) => s.side[0])).toEqual(EXAMPLE.done)
    expect(formats.mpl.steps.length).toBe(EXAMPLE.total)
  })

  it('fallback names are real and cover every hero the example mentions', () => {
    const real = new Map(heroes.heroes.map((h) => [h.slug, h.name]))
    for (const [slug, name] of Object.entries(EXAMPLE_NAMES)) expect(real.get(slug)).toBe(name)
    const mentioned = EXAMPLE_PICKS.flatMap((p) => p.evidence.flatMap((e) => e.hero ?? []))
    for (const s of [...EXAMPLE.blue, ...EXAMPLE.red, ...mentioned]) expect(EXAMPLE_NAMES).toHaveProperty(s)
  })

  it('shows every factor, each explained, adding up to the score', () => {
    for (const p of EXAMPLE_PICKS) {
      expect(Object.values(p.factors).reduce((a, b) => a + b, 0)).toBeCloseTo(p.score, 5)
      for (const f of factorRows(p)) expect(explainFactor(p, f.key, nameOf)).not.toBe('')
    }
  })
})
