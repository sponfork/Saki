/** Everything we know about one hero, for its hero page (port of profile.py). */
import type { GameData } from './data'

export const MIN_DUO_GAMES = 2 // one shared game says nothing; need at least two
export const MAX_LIST = 10 // each list shows the top 10; the UI says so

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function heroProfile(slug: string, data: GameData) {
  const hero = data.heroes.get(slug)!
  const strong: [string, number][] = []
  const weak: [string, number][] = []
  for (const [k, x] of data.beats) {
    const [a, b] = k.split('|')
    if (a === slug && data.heroes.has(b)) strong.push([b, x])
    if (b === slug && data.heroes.has(a)) weak.push([a, x])
  }
  const order = (p: [string, number], q: [string, number]) => q[1] - p[1] || byCodePoint(p[0], q[0])
  strong.sort(order)
  weak.sort(order)

  const duos: { slug: string; name: string; games: number; wins: number }[] = []
  for (const [k, [games, wins]] of data.duos) {
    const [a, b] = k.split('|')
    if ((a === slug || b === slug) && games >= MIN_DUO_GAMES) {
      const partner = a === slug ? b : a
      if (data.heroes.has(partner)) duos.push({ slug: partner, name: data.heroes.get(partner)!.name, games, wins })
    }
  }
  duos.sort((p, q) => q.games - p.games || q.wins - p.wins || byCodePoint(p.slug, q.slug))

  const pro = data.pro.get(slug)
  const named = ([s, x]: [string, number]) => ({ slug: s, name: data.heroes.get(s)!.name, edge_pp: x })
  return {
    slug: hero.slug, name: hero.name, title: hero.title,
    roles: [...hero.roles], lanes: [...hero.lanes], win_rate: hero.win_rate,
    strong_against: strong.slice(0, MAX_LIST).map(named),
    countered_by: weak.slice(0, MAX_LIST).map(named),
    pro: { games: data.proGames, picks: pro?.picks ?? 0, bans: pro?.bans ?? 0, wins: pro?.wins ?? 0 },
    duos: duos.slice(0, MAX_LIST),
  }
}
