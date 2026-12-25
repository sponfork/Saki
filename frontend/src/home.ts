import type { Suggestion } from './api'
import { SKIP } from './draft'

/**
 * Facts the homepage states about Saki's data. They are checked against the committed data
 * files in home.test.ts, so the page can't drift into saying something untrue after a re-scrape.
 */
export const PRO_GAMES = 557
// Shown until (or if) the API answers with the live counts.
export const HERO_COUNT = 134
export const FORMAT_COUNT = 2
export const PRO_SOURCE = 'MPL S18'

/**
 * The playable example on the homepage: an MPL draft with the bans skipped and four picks made,
 * blue to choose next (step 11 of 20, pick 5 of 10).
 */
export const EXAMPLE = {
  format: 'mpl',
  blue: ['tigreal', 'ling'],
  red: ['x-borg', 'joy'],
  // MPL order for the first 10 steps; b/r = side. The first 6 are bans.
  done: 'b r b r b r b r r b'.split(' '),
  total: 20,
}

/** The same draft as the list of moves the API and the draft board use. */
export const EXAMPLE_CHOICES = [...Array<string>(6).fill(SKIP), 'tigreal', 'x-borg', 'joy', 'ling']

/**
 * The engine's real top 3 for that draft, saved so the card works before (or without) the API.
 * home.test.ts re-runs the engine and fails if these go stale after a re-scrape.
 */
export const EXAMPLE_PICKS: Suggestion[] = [
  {
    slug: 'melissa', name: 'Melissa', score: 7.37,
    factors: { counters: 2.8, exposure: -1.0, lane: 3.0, plan: 1.11, wheel: -0.54, meta: 2.0 },
    evidence: [
      { type: 'counters', hero: 'joy', edge_pp: 2.8 },
      { type: 'open_counter', hero: 'belerick', edge_pp: 2.0 },
      { type: 'fills_lane', lanes: ['Gold'] },
      { type: 'plan', comp: 'protect', adds: [], fits: 'yes' },
      { type: 'wheel', comp: 'protect', enemy_comp: 'poke', advantage: -2, move: 'towards' },
      { type: 'meta', win_rate: 53.7, pro_presence: 0.45, pro_games: 557, source: 'MPL' },
    ],
  },
  {
    slug: 'moskov', name: 'Moskov', score: 7.16,
    factors: { counters: 4.0, exposure: -1.05, lane: 3.0, plan: 1.11, wheel: -0.54, meta: 0.64 },
    evidence: [
      { type: 'counters', hero: 'joy', edge_pp: 4.0 },
      { type: 'open_counter', hero: 'hanabi', edge_pp: 2.1 },
      { type: 'fills_lane', lanes: ['Gold'] },
      { type: 'plan', comp: 'protect', adds: [], fits: 'yes' },
      { type: 'wheel', comp: 'protect', enemy_comp: 'poke', advantage: -2, move: 'towards' },
      { type: 'meta', win_rate: 50.6, pro_presence: 0.23, pro_games: 557, source: 'MPL' },
    ],
  },
  {
    slug: 'bruno', name: 'Bruno', score: 6.7,
    factors: { counters: 2.7, exposure: -1.65, lane: 3.0, plan: 1.11, wheel: -0.49, meta: 2.03 },
    evidence: [
      { type: 'counters', hero: 'joy', edge_pp: 2.7 },
      { type: 'open_counter', hero: 'lolita', edge_pp: 3.3 },
      { type: 'fills_lane', lanes: ['Gold'] },
      { type: 'plan', comp: 'protect', adds: [], fits: 'yes' },
      { type: 'wheel', comp: 'protect', enemy_comp: 'poke', advantage: -2, move: 'towards' },
      { type: 'meta', win_rate: 56.2, pro_presence: 0.08, pro_games: 557, source: 'MPL' },
    ],
  },
]

/** Display names the example needs before the hero list loads. */
export const EXAMPLE_NAMES: Record<string, string> = {
  'belerick': 'Belerick',
  'bruno': 'Bruno',
  'hanabi': 'Hanabi',
  'joy': 'Joy',
  'ling': 'Ling',
  'lolita': 'Lolita',
  'melissa': 'Melissa',
  'moskov': 'Moskov',
  'tigreal': 'Tigreal',
  'x-borg': 'X.Borg',
}
