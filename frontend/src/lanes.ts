// Place a team's heroes into the 5 lanes. Heroes with two lanes can take either.
// Tries every assignment (at most 5 heroes x 2 lanes, so it's instant) and keeps
// the one that covers the most lanes, preferring each hero's first-listed lane.

export const LANES = ['EXP', 'Jungle', 'Mid', 'Gold', 'Roam'] as const
export type Lane = (typeof LANES)[number]

export interface LaneHero {
  slug: string
  lanes: string[]
  main?: string[] // the lanes pros use, when that's fewer; the others are a last resort
}

/** Returns lane -> hero slug for the lanes that can be filled. */
export function assignLanes(team: LaneHero[]): Partial<Record<Lane, string>> {
  let best: Partial<Record<Lane, string>> = {}
  let bestCount = -1
  let bestPenalty = Infinity

  const walk = (i: number, used: Partial<Record<Lane, string>>, count: number, penalty: number) => {
    if (i === team.length) {
      if (count > bestCount || (count === bestCount && penalty < bestPenalty)) {
        best = { ...used }
        bestCount = count
        bestPenalty = penalty
      }
      return
    }
    const hero = team[i]
    hero.lanes.forEach((lane, pref) => {
      if (LANES.includes(lane as Lane) && !used[lane as Lane]) {
        used[lane as Lane] = hero.slug
        walk(i + 1, used, count + 1, penalty + pref + (hero.main && !hero.main.includes(lane) ? 5 : 0))
        delete used[lane as Lane]
      }
    })
    walk(i + 1, used, count, penalty + 10) // this hero gets no lane of its own
  }

  walk(0, {}, 0, 0)
  return best
}
