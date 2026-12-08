import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { getHeroes, type Hero } from '../api'
import { Portrait } from '../components/Portrait'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'

const ROLES = ['All', 'Tank', 'Fighter', 'Assassin', 'Mage', 'Marksman', 'Support']

/** /heroes: every hero, each linking to its own page. */
export function HeroIndex() {
  const [heroes, setHeroes] = useState<Hero[]>([])
  const [error, setError] = useState<string | null>(null)
  const [role, setRole] = useState('All')
  const [query, setQuery] = useState('')

  useEffect(() => {
    document.title = 'Heroes · Saki'
    getHeroes().then(setHeroes).catch(() => setError("Can't reach the Saki API."))
  }, [])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return heroes.filter((h) => (role === 'All' || h.roles.includes(role)) && (!q || h.name.toLowerCase().includes(q)))
  }, [heroes, role, query])

  return (
    <div className="app page">
      <SiteHeader />
      <main className="heroes" aria-labelledby="heroes-title">
        <h1 id="heroes-title" className="page-title" tabIndex={-1}>HEROES</h1>
        <div className="heroes-bar">
          <div className="roles" role="group" aria-label="Filter by role">
            {ROLES.map((r) => (
              <button key={r} type="button" aria-pressed={role === r} className={`chip cut-sm ${role === r ? 'chip-on' : ''}`} onClick={() => setRole(r)}>
                {r.toUpperCase()}
              </button>
            ))}
          </div>
          <label className="search">
            <span className="eyebrow">SEARCH</span>
            <input type="search" placeholder="Hero name" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        <ul className="hero-grid hero-links">
          {visible.map((h) => (
            <li key={h.slug}>
              <Link to={`/hero/${h.slug}`} className="hero cut">
                <span className="hero-art"><Portrait slug={h.slug} name={h.name} className="hero-img" /></span>
                <span className="hero-name">{h.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        {heroes.length > 0 && visible.length === 0 && <p className="muted">No heroes match.</p>}
      </main>
      <SiteFooter />
    </div>
  )
}
