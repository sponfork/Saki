import { describe, expect, it } from 'vitest'
import type { Hero, HeroProfile } from './api'
import { edgeChips, profileEvidence } from './preview'
import { searchHeroes } from './search'

const hero = (name: string, role: string): Hero => ({
  slug: name.toLowerCase(), name, roles: [role], lanes: [], win_rate: 50, peak_phase: null, weak_phase: null, tags: [], tags_checked: false,
})
const pool = [hero('Selina', 'Assassin'), hero('Ling', 'Assassin'), hero('X.Borg', 'Fighter'), hero('Yi Sun-shin', 'Marksman')]
const names = (q: string, role = 'All') => searchHeroes(pool, q, role).map((h) => h.name)

describe('hero search', () => {
  it('ignores case, spaces and punctuation', () => {
    expect(names('xborg')).toEqual(['X.Borg'])
    expect(names('YISUN')).toEqual(['Yi Sun-shin'])
  })
  it('puts names that start with the text first', () => expect(names('lin')).toEqual(['Ling', 'Selina']))
  it('searches every role while typing, and filters by role otherwise', () => {
    expect(names('xb', 'Assassin')).toEqual(['X.Borg'])
    expect(names('', 'Fighter')).toEqual(['X.Borg'])
    expect(names(' . ', 'Fighter')).toEqual(['X.Borg']) // nothing searchable typed
  })
})

describe('hero preview', () => {
  const ling = {
    slug: 'ling', name: 'Ling',
    strong_against: [{ slug: 'x-borg', name: 'X.Borg', edge_pp: 3.5 }, { slug: 'gloo', name: 'Gloo', edge_pp: 3.7 }],
    countered_by: [{ slug: 'saber', name: 'Saber', edge_pp: 4.1 }],
  } as HeroProfile
  const nameOf = (s: string) => ({ 'x-borg': 'X.Borg', saber: 'Saber' })[s] ?? s

  it('for a pick, compares with enemy picks only', () => {
    expect(profileEvidence(ling, 'pick', ['gloo'], ['x-borg', 'saber'])).toEqual([
      { type: 'counters', hero: 'x-borg', edge_pp: 3.5 },
      { type: 'countered_by', hero: 'saber', edge_pp: 4.1 },
    ])
  })
  it('for a ban, shows who it threatens on our side', () => {
    expect(profileEvidence(ling, 'ban', ['x-borg'], ['gloo'])).toEqual([{ type: 'threatens', hero: 'x-borg', edge_pp: 3.5 }])
  })
  it('turns evidence into signed chips', () => {
    const chips = edgeChips(profileEvidence(ling, 'pick', [], ['x-borg', 'saber']), 'Ling', nameOf)
    expect(chips.get('x-borg')).toEqual({ text: '+3.5', good: true, label: 'Ling counters X.Borg by 3.5 points' })
    expect(chips.get('saber')).toEqual({ text: '−4.1', good: false, label: 'Saber counters Ling by 4.1 points' })
  })
})
