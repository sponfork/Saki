/**
 * Facts the homepage states about Saki's data. They are checked against the committed data
 * files in home.test.ts, so the page can't drift into saying something untrue after a re-scrape.
 */
export const PRO_GAMES = 113
// Shown until (or if) the API answers with the live counts.
export const HERO_COUNT = 133
export const FORMAT_COUNT = 2
export const PRO_SOURCE = 'MPL S18 PLAYOFFS'

/**
 * The example draft card on the homepage: a frozen MPL draft after 6 bans and 4 picks, with blue
 * to pick next (step 11 of 20, pick 5 of 10). The factor numbers are ones the engine can really
 * produce (lane fill is a flat +3.0 in scoring.py WEIGHTS), and they add up to the score.
 */
export const EXAMPLE = {
  blue: ['tigreal', 'ling'], // roam + jungle, so EXP is open for Chou
  red: ['x-borg', 'joy'], // Chou's only edge here is +3.1 pp into X.Borg
  pick: 'chou',
  factors: { counter: 3.1, lane: 3.0, meta: 1.1 },
  note: 'Counters X.Borg (+3.1 pp) and fills blue’s open EXP lane.',
  // MPL order for the first 10 steps; b/r = side. The first 6 are bans.
  done: 'b r b r b r b r r b'.split(' '),
  total: 20,
}

export const exampleScore = () => {
  const { counter, lane, meta } = EXAMPLE.factors
  return Math.round((counter + lane + meta) * 10) / 10
}
