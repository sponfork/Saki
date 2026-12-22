import type { Suggestion } from './api'
import { SKIP } from './draft'

/**
 * Facts the homepage states about Saki's data. They are checked against the committed data
 * files in home.test.ts, so the page can't drift into saying something untrue after a re-scrape.
 */
export const PRO_GAMES = 557
// Shown until (or if) the API answers with the live counts.
export const HERO_COUNT = 133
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
    slug: 'moskov', name: 'Moskov', score: 6.51,
    factors: { counters: 4.1, exposure: -1.05, lane: 3.0, meta: 0.46 },
    evidence: [
      { type: 'counters', hero: 'joy', edge_pp: 4.1 },
      { type: 'open_counter', hero: 'hanabi', edge_pp: 2.1 },
      { type: 'fills_lane', lanes: ['Gold'] },
      { type: 'meta', win_rate: 50.0, pro_presence: 0.23, pro_games: 557, source: 'MPL' },
    ],
  },
  {
    slug: 'paquito', name: 'Paquito', score: 6.51,
    factors: { counters: 3.3, exposure: -1.45, lane: 3.0, meta: 1.66 },
    evidence: [
      { type: 'counters', hero: 'x-borg', edge_pp: 3.3 },
      { type: 'open_counter', hero: 'esmeralda', edge_pp: 2.9 },
      { type: 'fills_lane', lanes: ['EXP', 'Jungle'] },
      { type: 'meta', win_rate: 49.9, pro_presence: 0.85, pro_games: 557, source: 'MPL' },
    ],
  },
  {
    slug: 'benedetta', name: 'Benedetta', score: 5.96,
    factors: { counters: 4.1, exposure: -1.7, lane: 3.0, meta: 0.56 },
    evidence: [
      { type: 'counters', hero: 'x-borg', edge_pp: 4.1 },
      { type: 'open_counter', hero: 'phoveus', edge_pp: 3.4 },
      { type: 'fills_lane', lanes: ['EXP'] },
      { type: 'meta', win_rate: 51.8, pro_presence: 0.01, pro_games: 557, source: 'MPL' },
    ],
  },
]

/** Display names the example needs before the hero list loads. */
export const EXAMPLE_NAMES: Record<string, string> = {
  tigreal: 'Tigreal', ling: 'Ling', 'x-borg': 'X.Borg', joy: 'Joy',
  hanabi: 'Hanabi', esmeralda: 'Esmeralda', phoveus: 'Phoveus',
}
