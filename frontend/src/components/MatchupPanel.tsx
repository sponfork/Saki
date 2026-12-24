import * as m from 'motion/react-m'
import type { Matchup, Side } from '../api'
import type { NameOf } from '../evidence'
import { compEdgeLine, compLine } from '../comps'
import { FACTOR_LABELS, tipLine, verdictLine } from '../matchup'

interface Props {
  matchup: Matchup
  nameOf: NameOf
  stale: boolean // this is for the previous move; the new one is loading
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`
const MAX_SWING = 20 // a margin this big (or bigger) fills the bar

/**
 * Whose draft is stronger, and a game plan for each side. Everything comes from the
 * engine (backend/engine/matchup.py): scores, verdict and tips. This only lays them out.
 */
export function MatchupPanel({ matchup, nameOf, stale }: Props) {
  const clamped = Math.max(-MAX_SWING, Math.min(MAX_SWING, matchup.margin))
  const blueShare = 50 + (clamped / MAX_SWING) * 50 // % of the bar that is blue

  const side = (s: Side) => {
    const r = matchup[s]
    const picked = r.evidence.length > 0 // every pick adds win-rate evidence
    const tips = [...(picked ? [compLine(r.comp)] : []), ...r.plan.map((t) => tipLine(t, nameOf)).filter((t) => t !== null)]
    return (
      <div className={`mu-side mu-${s}`}>
        <div className="mu-side-head">
          <span className={`eyebrow side-${s}`}>{s.toUpperCase()} GAME PLAN</span>
          <span className={`mu-score num side-${s}`}>{signed(r.score)}</span>
        </div>
        {Object.keys(r.factors).length > 0 && (
          <p className="muted small num">
            {Object.entries(r.factors).map(([k, v]) => `${FACTOR_LABELS[k] ?? k} ${signed(v)}`).join(' · ')}
          </p>
        )}
        {tips.length ? (
          <ul className="mu-tips">
            {tips.map((t, i) => (
              <li key={i} className="mu-tip cut-sm">
                <span className="mu-tip-title">{t.title}</span>
                <span>{t.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Pick a hero to get a plan.</p>
        )}
      </div>
    )
  }

  const compEdge = compEdgeLine(matchup)

  return (
    <section className={`panel cut matchup ${stale ? 'is-stale' : ''}`} aria-label="Draft matchup" aria-busy={stale}>
      <div className="panel-head">
        <h2 className="panel-title">DRAFT MATCHUP</h2>
        <span className="muted small">draft edge from counter data, not a win prediction</span>
      </div>
      <p className="mu-verdict" aria-live="polite">{verdictLine(matchup)}</p>
      {matchup.verdict !== null && (
        <div className="mu-bar" role="img" aria-label={`Blue ${signed(matchup.blue.score)}, red ${signed(matchup.red.score)}`}>
          <m.span className="mu-bar-blue" initial={false} animate={{ width: `${blueShare}%` }} transition={{ type: 'spring', stiffness: 260, damping: 30 }} />
          <span className="mu-bar-mid" />
        </div>
      )}
      {compEdge && <p className="mu-comp">{compEdge} <span className="muted small">Coaching advice: it isn't part of the score above.</span></p>}
      <div className="mu-sides">
        {side('blue')}
        {side('red')}
      </div>
    </section>
  )
}
