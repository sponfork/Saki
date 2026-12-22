import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Action, Hero, Side } from '../api'
import { searchHeroes, searchKey } from '../search'
import { usePreviewEvents, type OnPreview } from '../usePreviewEvents'
import { Portrait } from './Portrait'

const ROLES = ['All', 'Tank', 'Fighter', 'Assassin', 'Mage', 'Marksman', 'Support']
const FIND_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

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
  action: Action
  onPick: (slug: string) => void
  onPreview: OnPreview
  onNext: (slug: string | null) => void // the hero Enter would choose, while searching
}

/** memo: previewing a hero re-renders the board, but these 133 buttons don't need to. */
export const HeroGrid = memo(function HeroGrid({ heroes, taken, ranks, threat, disabled, action, onPick, onPreview, onNext }: Props) {
  const [role, setRole] = useState('All')
  const [query, setQuery] = useState('')
  const [showSaki, setShowSaki] = useState(true)
  const input = useRef<HTMLInputElement>(null)
  const previewEvents = usePreviewEvents(onPreview)

  const visible = useMemo(() => searchHeroes(heroes, query, role), [heroes, role, query])
  const typing = searchKey(query) !== ''
  // The hero Enter will choose: the first match nobody has taken.
  const next = typing && !disabled ? visible.find((h) => !taken.has(h.slug)) : undefined
  const status = typing && visible.length === 0 ? 'No heroes match.'
    : typing && !next && !disabled ? `${visible[0].name} is already taken.` : null

  const nextSlug = next?.slug ?? null
  useEffect(() => { onNext(nextSlug) }, [nextSlug, onNext])

  // Ctrl/Cmd+K jumps to the search box from anywhere on the board.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      input.current?.focus({ preventScroll: true })
      input.current?.scrollIntoView({ block: 'start' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // A form, so the Enter/Go key on phone keyboards works too. Clearing the box right away
  // means a fast second Enter finds nothing to pick.
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Nothing to pick (taken, or no match): select the text so the next name replaces it.
    if (!next) { input.current?.select(); return }
    onPick(next.slug)
    setQuery('')
  }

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
          <form className="search" role="search" onSubmit={submit}>
            <label htmlFor="hero-search" className="eyebrow">SEARCH</label>
            <input id="hero-search" ref={input} type="search" placeholder="Hero name, then Enter" autoComplete="off" enterKeyHint="go"
              value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery('') }} />
            <kbd className="find-key">{FIND_KEY}</kbd>
          </form>
        </div>
      </div>

      {/* Always one line tall, so messages never push the grid down. */}
      <p className="grid-status muted small" role="status">
        {status ?? (disabled ? '' : (
          <>
            <span className="hint-touch">Tap to {action}. Hold for details.</span>
            <span className="hint-mouse">Click to {action}. Hover for details.</span>
          </>
        ))}
      </p>

      <div className="hero-grid" {...previewEvents}>
        {visible.map((h) => {
          const t = taken.get(h.slug)
          const rank = showSaki ? ranks.get(h.slug) : undefined
          const isThreat = showSaki && threat === h.slug && !t
          const isNext = next?.slug === h.slug
          const badge = t ? `${t.side.toUpperCase()} ${t.action === 'ban' ? 'BAN' : ''}`.trim()
            : rank ? `#${rank}` : isThreat ? 'THREAT' : null
          const cls = ['hero', 'cut', t ? `hero-taken side-${t.side}` : '', rank && !t ? 'hero-ranked' : '', isThreat ? 'hero-threat' : '', isNext ? 'hero-next' : ''].join(' ')
          const label = t ? `${h.name}, ${t.side} ${t.action}` : rank ? `${h.name}, Saki's pick number ${rank}` : isThreat ? `${h.name}, counters Saki's top pick` : h.name
          return (
            <button key={h.slug} type="button" data-slug={t || disabled ? undefined : h.slug} className={cls} disabled={disabled || !!t} onClick={() => onPick(h.slug)} aria-label={label} aria-describedby="hero-dock">
              <span className="hero-art">
                <Portrait slug={h.slug} name={h.name} className="hero-img" />
                {badge && <span className={`badge ${t ? `bg-${t.side}` : rank ? 'badge-rank' : 'badge-threat'}`}>{badge}</span>}
                {isNext && <span className="badge badge-next">ENTER</span>}
              </span>
              <span className="hero-name">{h.name}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
})
