/** heroes.json + pro_matches.json -> lookup tables the engine can query quickly (port of data.py). */
import { COMPS, heroFit, type Comp, type Team } from './comps'
import { round2 } from './pyround'

export interface Hero {
  slug: string
  name: string
  title: string
  roles: string[]
  lanes: string[] // the lanes to suggest the hero for (see playedLanes)
  all_lanes: string[] // every lane mlbbhub lists, also ones pros never use
  win_rate: number // overall ranked win rate, %
  peak_phase: string | null
  weak_phase: string | null
  tags: string[] // what the hero does, see comps.ts
  tags_checked: boolean // the owner confirmed them
}

export interface ProStats { picks: number; bans: number; wins: number }

export interface GameData {
  heroes: Map<string, Hero> // in heroes.json order (the engine relies on this order for ties)
  beats: Map<string, number> // key `${a}|${b}`: pp hero a gains when facing hero b
  pro: Map<string, ProStats>
  proGames: number
  proLabel: string // what evidence calls these games
  duos: Map<string, [number, number]> // key `${a}|${b}` with a < b: [games, wins] on the same pro team
  typicalFit: Record<Comp, number> // the average hero's fit per comp
  seen: Map<string, number> // picks + bans per hero in pro games (which ones: see data.py)
  seenGames: number
}

/** The tags of each hero, as comps.ts wants them. */
export const teamTags = (d: GameData, slugs: string[]): Team => slugs.map((s) => d.heroes.get(s)!.tags)

export const pairKey = (a: string, b: string) => `${a}|${b}`

/** How much a beats b, in pp. 0 when the pair was not measured. */
export const edge = (d: GameData, a: string, b: string) => d.beats.get(pairKey(a, b)) ?? 0

/** Share of pro games where this hero was picked or banned (0..1). */
/** [games, wins] for a and b picked on the same pro team. [0, 0] when never seen together. */
export const duo = (d: GameData, a: string, b: string): [number, number] => d.duos.get(a < b ? pairKey(a, b) : pairKey(b, a)) ?? [0, 0]

export function presence(d: GameData, slug: string): number {
  const p = d.pro.get(slug)
  return p && d.proGames ? (p.picks + p.bans) / d.proGames : 0
}

type EdgeJson = { slug: string; edge_pp: number }
type HeroJson = Omit<Hero, 'title' | 'all_lanes' | 'peak_phase' | 'weak_phase' | 'tags' | 'tags_checked'> & {
  title?: string; peak_phase?: string | null; weak_phase?: string | null
  countered_by: EdgeJson[]; strong_against: EdgeJson[]
}
type TeamJson = { picks: string[]; bans: string[] }
type TagsJson = { heroes: Record<string, { tags: string[]; checked: boolean }> }
type GameJson = { winner: string; blue: TeamJson; red: TeamJson }

type ProJson = { label?: string; picks_in_lane_order?: boolean; games: GameJson[] }

// Liquipedia lists a team's picks lane by lane, in this order. Only trusted for files that say so.
const PICK_ORDER = ['EXP', 'Jungle', 'Mid', 'Gold', 'Roam']
const MIN_LANE_GAMES = 10 // with fewer pro picks, a lane nobody played proves nothing
const MIN_LANE_SHARE = 0.1 // a lane needs this share of the hero's pro picks; less is a one-off, not a flex

/** The hero's lanes minus those pros (almost) never use, e.g. Aulus: Jungle/EXP -> Jungle (see data.py). */
function playedLanes(lanes: string[], slug: string, proJson?: ProJson): string[] {
  if (!proJson?.picks_in_lane_order) return lanes
  const seen: string[] = []
  for (const g of proJson.games) {
    for (const side of ['blue', 'red'] as const) {
      const i = g[side].picks.indexOf(slug)
      if (i >= 0) seen.push(PICK_ORDER[i])
    }
  }
  if (seen.length < MIN_LANE_GAMES) return lanes
  const played = lanes.filter((l) => seen.filter((x) => x === l).length >= MIN_LANE_SHARE * seen.length)
  return played.length ? played : lanes
}

/** proLanes: suggest heroes only for the lanes pros play them in; false keeps mlbbhub's lanes (Ranked).
 * seasonRates: use nothing measured before the season reset. See build_game_data in data.py. */
export function buildGameData(heroesJson: { heroes: HeroJson[] }, proJson?: ProJson, tagsJson?: TagsJson, allPro: ProJson[] = [], seasonRates?: { win_rates: Record<string, number> }, proLanes = true): GameData {
  const heroes = new Map<string, Hero>()
  for (const h of heroesJson.heroes) {
    heroes.set(h.slug, {
      slug: h.slug, name: h.name, title: h.title ?? '', roles: h.roles, lanes: proLanes ? playedLanes(h.lanes, h.slug, proJson) : h.lanes, all_lanes: h.lanes,
      win_rate: seasonRates ? seasonRates.win_rates[h.slug] : h.win_rate,
      peak_phase: seasonRates ? null : h.peak_phase ?? null, weak_phase: seasonRates ? null : h.weak_phase ?? null,
      tags: tagsJson?.heroes[h.slug]?.tags ?? [], tags_checked: tagsJson?.heroes[h.slug]?.checked ?? false,
    })
  }
  const typicalFit = Object.fromEntries(COMPS.map((c) => {
    let total = 0
    for (const h of heroes.values()) total += heroFit(h.tags, c)
    return [c, total / heroes.size]
  })) as Record<Comp, number>

  // A matchup can appear on both heroes' pages; average just in case (same as Python).
  const seen = new Map<string, number[]>()
  const add = (k: string, v: number) => { const l = seen.get(k); if (l) l.push(v); else seen.set(k, [v]) }
  for (const h of heroesJson.heroes) {
    for (const e of h.countered_by) add(pairKey(e.slug, h.slug), e.edge_pp)
    for (const e of h.strong_against) add(pairKey(h.slug, e.slug), e.edge_pp)
  }
  const beats = new Map<string, number>()
  if (!seasonRates) for (const [k, v] of seen) beats.set(k, round2(v.reduce((a, b) => a + b, 0) / v.length))

  const pro = new Map<string, ProStats>()
  const duos = new Map<string, [number, number]>()
  const games = proJson?.games ?? []
  const stats = (slug: string) => {
    let s = pro.get(slug)
    if (!s) { s = { picks: 0, bans: 0, wins: 0 }; pro.set(slug, s) }
    return s
  }
  for (const g of games) {
    for (const side of ['blue', 'red'] as const) {
      const won = g.winner === side ? 1 : 0
      const team = [...g[side].picks].sort() // plain code-point sort, like Python's sorted()
      team.forEach((a, i) => {
        for (const b of team.slice(i + 1)) {
          const d = duos.get(pairKey(a, b)) ?? [0, 0]
          duos.set(pairKey(a, b), [d[0] + 1, d[1] + won])
        }
      })
      for (const slug of g[side].picks) { const s = stats(slug); s.picks++; s.wins += won }
      for (const slug of g[side].bans) stats(slug).bans++
    }
  }
  const allGames = allPro.flatMap((p) => p.games)
  const appearances = new Map<string, number>()
  for (const g of allGames) {
    for (const side of ['blue', 'red'] as const) {
      for (const slug of [...g[side].picks, ...g[side].bans]) appearances.set(slug, (appearances.get(slug) ?? 0) + 1)
    }
  }
  return { heroes, seen: appearances, seenGames: allGames.length, beats, pro, proGames: games.length, proLabel: proJson?.label ?? 'MPL', duos, typicalFit }
}
