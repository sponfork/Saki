import type { Action, Evidence, Hero, Suggestion } from '../api'
import { evidenceLine, factorRows, type NameOf } from '../evidence'
import { tagList } from '../comps'
import type { Lane } from '../lanes'
import { Portrait } from './Portrait'

interface Props {
  hero: Hero
  action: Action
  suggestion: Suggestion | undefined // the engine's score, if the hero is in its top list
  rank: number
  evidence: Evidence[] // known matchups, for a hero outside the top list
  topCount: number
  lane: Lane | null
  loading: boolean // the engine is scoring the latest move
  held: boolean // opened by a long press: on a phone the dock only shows then
  nameOf: NameOf
  onClose: () => void
}

/**
 * The strip at the bottom of the board: details of the hero being previewed, or of Saki's top
 * pick. It floats over the page at a fixed height, so previewing never moves the grid.
 */
export function HeroDock({ hero, action, suggestion, rank, evidence, topCount, lane, loading, held, nameOf, onClose }: Props) {
  const lines = (suggestion?.evidence ?? evidence).map((e) => evidenceLine(e, nameOf)).filter(Boolean).join(' · ')
  const outside = `Not in Saki's top ${topCount}${lane ? ` ${lane} heroes` : ''} for this ${action}.`
  return (
    <aside id="hero-dock" className={`hero-dock ${held ? 'is-held' : ''}`} aria-label="Hero details">
      {/* Keyed on the hero, so the new contents fade in. */}
      <div key={hero.slug} className={`dock-body ${loading ? 'is-stale' : ''}`}>
        <Portrait slug={hero.slug} name={hero.name} className="dock-portrait cut-sm" />
        <div className="dock-who">
          <span className="dock-name">{suggestion && <span className="gold-text">#{rank} </span>}{hero.name.toUpperCase()}</span>
          <span className="muted small num">{hero.lanes.join('/')} · {hero.win_rate.toFixed(1)}% ranked WR</span>
        </div>
        {suggestion && <span className="dock-score num">{suggestion.score.toFixed(2)}</span>}
        <div className="dock-why">
          {suggestion ? (
            <ul className="dock-factors small num" aria-label="Score factors">
              {factorRows(suggestion).map((f) => <li key={f.key}><i className={f.className} />{f.label} {f.value}</li>)}
            </ul>
          ) : (
            <span className="small">{loading ? 'Scoring this position…' : outside}</span>
          )}
          {lines && <span className="dock-lines small">{lines}</span>}
          {/* The tags behind the comp scores, so a wrong one is easy to spot. */}
          {hero.tags.length > 0 && <span className="dock-lines dock-tags small">Brings {tagList(hero.tags)}</span>}
        </div>
      </div>
      {held && <button type="button" className="btn btn-ghost cut-sm dock-close" onClick={onClose} aria-label="Close hero details">✕</button>}
    </aside>
  )
}
