// The TypeScript engine must agree with the Python one on every number.
// Fixtures come from `npm run parity` (scripts/make_parity_fixtures.py).
import { describe, expect, it } from 'vitest'
import heroesJson from '../../data/heroes.json'
import proJson from '../../data/pro_matches.json'
import seasonJson from '../../data/season_matches.json'
import seasonRates from '../../data/season_win_rates.json'
import tagsJson from '../../data/hero_tags.json'
import parity from './fixtures/parity.json'
import { buildGameData } from '../src/engine/data'
import { FORMATS } from '../src/engine/formats'
import { apply, currentStep, newDraft } from '../src/engine/draft'
import { matchup } from '../src/engine/matchup'
import { heroProfile } from '../src/engine/profile'
import { suggest } from '../src/engine/scoring'
import { buildMessages } from '../src/llm/saki'

const mplData = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never, undefined, false)
const proLanesData = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never)
const seasonData = buildGameData(heroesJson as never, seasonJson as never, tagsJson as never, [seasonJson] as never, seasonRates)

type Position = { format: string; choices: string[]; suggestions: unknown[]; fact_sheet?: string; lane?: string; matchup: unknown }

describe('parity with the Python engine', () => {
  const positions = (parity as { positions: Position[] }).positions

  it('has fixtures', () => expect(positions.length).toBeGreaterThan(100))

  it.each(positions.map((p, i) => [i, p] as const))('position %i: same suggestions and fact sheet', (_, p) => {
    const data = { mpl: mplData, mpl_pro_lanes: proLanesData, season: seasonData }[FORMATS[p.format].pro_data]!
    let state = newDraft(p.format)
    for (const c of p.choices) state = apply(state, c, data)
    const sug = suggest(state, data, 15, p.lane ?? null)
    expect(sug).toEqual(p.suggestions)
    // toEqual ignores key order; the factor order matters (it's how the UI and LLM list them).
    const keyOrder = (xs: { factors: Record<string, number> }[]) => xs.map((s) => Object.keys(s.factors))
    expect(keyOrder(sug)).toEqual(keyOrder(p.suggestions as { factors: Record<string, number> }[]))
    expect(matchup(state, data)).toEqual(p.matchup)
    if (currentStep(state)) {
      expect(buildMessages(state, sug.slice(0, 8), data, p.lane ?? null)[1].content).toBe(p.fact_sheet)
    }
  })

  it('same hero profiles', () => {
    const profiles = (parity as { profiles: Record<string, unknown> }).profiles
    for (const [slug, expected] of Object.entries(profiles)) expect(heroProfile(slug, mplData)).toEqual(expected)
  })
})
