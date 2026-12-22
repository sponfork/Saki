import type { Hero } from './api'

/** "X.Borg", "x borg" and "XBORG" all become "xborg", so any spelling finds the hero. */
export const searchKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Heroes to show in the grid. While something is typed we search every role (you already know
 * who you want); names that START with the text come first, so "li" + Enter gives Ling, not Helcurt.
 */
export function searchHeroes(heroes: Hero[], query: string, role: string): Hero[] {
  const q = searchKey(query)
  if (!q) return heroes.filter((h) => role === 'All' || h.roles.includes(role))
  const hits = heroes.filter((h) => searchKey(h.name).includes(q))
  const starts = (h: Hero) => searchKey(h.name).startsWith(q)
  return [...hits.filter(starts), ...hits.filter((h) => !starts(h))]
}
