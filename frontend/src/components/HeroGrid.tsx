import { useMemo, useState } from 'react'
import type { Action, Hero, Side } from '../api'
import { Portrait } from './Portrait'

const ROLES = ['All', 'Tank', 'Fighter', 'Assassin', 'Mage', 'Marksman', 'Support']

export interface Taken {
  side: Side
  action: Action
}

interface Props {
  heroes: Hero[]
  taken: Map<string, Taken>
  ranks: Map<string, number> // slug -> Saki's rank (1 = best)
  threat: string | null // a hero that counters Saki's top pick
  disabled: boolean
  onPick: (slug: string) => void
}

export function HeroGrid({ heroes, taken, ranks, threat, disabled, onPick }: Props) {
  const [role, setRole] = useState('All')
  const [query, setQuery] = useState('')
  const [showSaki, setShowSaki] = useState(true)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return heroes.filter((h) => (role === 'All' || h.roles.includes(role)) && (!q || h.name.toLowerCase().includes(q)))
  }, [heroes, role, query])

  return (
    <section className="heroes" aria-label="Hero select">
      <div className="heroes-bar">
        <div className="roles" role="group" aria-label="Filter by role">
          {ROLES.map((r) => (
            <button key={r} type="button" aria-pressed={role === r} className={`chip cut-sm ${role === r ? 'chip-on' : ''}`} onClick={() => setRole(r)}>
              {r.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="heroes-tools">
          <label className="check">
            <input type="checkbox" checked={showSaki} onChange={(e) => setShowSaki(e.target.checked)} /> Show Saki's picks
          </label>
          <label className="search">
            <span className="eyebrow">SEARCH</span>
            <input type="search" placeholder="Hero name" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="hero-grid">
        {visible.map((h) => {
          const t = taken.get(h.slug)
          const rank = showSaki ? ranks.get(h.slug) : undefined
          const isThreat = showSaki && threat === h.slug && !t
          const badge = t ? `${t.side.toUpperCase()} ${t.action === 'ban' ? 'BAN' : ''}`.trim()
            : rank ? `#${rank}` : isThreat ? 'THREAT' : null
          const cls = ['hero', 'cut', t ? `hero-taken side-${t.side}` : '', rank && !t ? 'hero-ranked' : '', isThreat ? 'hero-threat' : ''].join(' ')
          const label = t ? `${h.name}, ${t.side} ${t.action}` : rank ? `${h.name}, Saki's pick number ${rank}` : isThreat ? `${h.name}, counters Saki's top pick` : h.name
          return (
            <button key={h.slug} type="button" className={cls} disabled={disabled || !!t} onClick={() => onPick(h.slug)} aria-label={label} title={`${h.name} · ${h.roles.join('/')} · ${h.lanes.join('/')} · ${h.win_rate}% WR`}>
              <span className="hero-art">
                <Portrait slug={h.slug} name={h.name} className="hero-img" />
                {badge && <span className={`badge ${t ? `bg-${t.side}` : rank ? 'badge-rank' : 'badge-threat'}`}>{badge}</span>}
              </span>
              <span className="hero-name">{h.name}</span>
            </button>
          )
        })}
        {visible.length === 0 && <p className="muted">No heroes match.</p>}
      </div>
    </section>
  )
}
