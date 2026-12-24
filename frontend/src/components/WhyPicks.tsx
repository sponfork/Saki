import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import type { Step, Suggestion } from '../api'
import { evidenceLine, FACTOR_CLASS, splitFactors, type NameOf } from '../evidence'
import { LANES, type Lane } from '../lanes'
import { usePreviewEvents, type OnPreview } from '../usePreviewEvents'
import { Portrait } from './Portrait'

const PX_PER_POINT = 16
const EASE_OUT = [0.22, 1, 0.36, 1] as const

interface Props {
  step: Step | null
  suggestions: Suggestion[]
  nameOf: NameOf
  onPick: (slug: string) => void
  onPreview: OnPreview
  stale: boolean // these rows are for the previous move; the new ones are loading
  lane: Lane | null // only heroes who can play this lane (null = any)
  onLane: (lane: Lane | null) => void
}

/** A score bar segment that grows from the zero line (scaleX, never width: no layout work). */
function Seg({ className, width, delay }: { className: string; width: number; delay: number }) {
  return (
    <m.span
      className={`seg ${className}`}
      style={{ width }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.26, ease: EASE_OUT, delay }}
    />
  )
}

export function WhyPicks({ step, suggestions, nameOf, onPick, onPreview, stale, lane, onLane }: Props) {
  const previewEvents = usePreviewEvents(onPreview)
  const verb = step?.action === 'ban' ? 'ban' : 'pick'
  return (
    <article className={`panel cut why ${stale ? 'is-stale' : ''}`} aria-label="Why these picks" aria-busy={stale} data-side={step?.side} {...previewEvents}>
      <div className="panel-head">
        <h2 className="panel-title">WHY THESE {step?.action === 'ban' ? 'BANS' : 'PICKS'}</h2>
        <span className="muted small"><span className="hint-mouse">click a row to {verb}</span><span className="hint-touch">tap to {verb}, hold for details</span></span>
      </div>
      {/* Lane filter: the engine ranks only heroes who can play the chosen lane. */}
      <div className="lane-filter" role="group" aria-label="Suggest heroes for lane">
        {([null, ...LANES] as (Lane | null)[]).map((l) => (
          <button key={l ?? 'any'} type="button" aria-pressed={l === lane} className={`chip cut-sm ${l === lane ? 'chip-on' : ''}`} onClick={() => onLane(l)}>
            {(l ?? 'Any').toUpperCase()}
          </button>
        ))}
      </div>
      {!stale && step && lane && suggestions.length === 0 && (
        <p className="muted small">No {lane} heroes left to {verb}.</p>
      )}
      <AnimatePresence initial={false} mode="popLayout">
        {suggestions.slice(0, 3).map((s, i) => {
          const { gains, risks } = splitFactors(s)
          const lines = s.evidence.map((e) => evidenceLine(e, nameOf)).filter(Boolean)
          const meta = s.evidence.find((e) => e.type === 'meta')
          // Keyed by hero + step: a hero that stays in the list slides to its new rank
          // (layout animation), and its bars regrow because its score changed.
          return (
            <m.button
              key={s.slug}
              layout
              data-slug={s.slug}
              type="button"
              className={`why-row cut-sm ${i === 0 ? 'why-top' : ''}`}
              // aria-disabled, not disabled: a disabled button drops keyboard focus to <body>.
              onClick={() => { if (!stale) onPick(s.slug) }}
              aria-disabled={stale}
              aria-label={`${verb === 'ban' ? 'Ban' : 'Pick'} ${s.name}, score ${s.score.toFixed(2)}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 35, opacity: { duration: 0.16, delay: i * 0.04 } }}
            >
              <span className="why-main">
                <Portrait slug={s.slug} name={s.name} className="why-portrait cut-sm" />
                <span className="why-name">
                  <span className="why-title">{String(i + 1).padStart(2, '0')} {s.name.toUpperCase()}</span>
                  {meta && <span className="muted small">{meta.win_rate?.toFixed(1)}% ranked WR · {Math.round((meta.pro_presence ?? 0) * 100)}% {meta.source ?? 'MPL'} presence</span>}
                </span>
                <span className="why-score num">{s.score.toFixed(2)}</span>
              </span>
              <span className="bar" aria-hidden="true" key={`${s.slug}-${s.score}`}>
                <span className="bar-neg">
                  {risks.map(([k, v], j) => <Seg key={k} className="seg-risk" width={v * PX_PER_POINT} delay={j * 0.03} />)}
                </span>
                <span className="bar-zero" />
                <span className="bar-pos">
                  {gains.map(([k, v], j) => <Seg key={k} className={FACTOR_CLASS[k] ?? 'seg-meta'} width={v * PX_PER_POINT} delay={j * 0.03} />)}
                </span>
              </span>
              <span className="why-lines small">{lines.join(' · ')}</span>
            </m.button>
          )
        })}
      </AnimatePresence>
      <div className="legend small">
        <span><i className="seg-counter" />{step?.action === 'ban' ? 'threat' : 'counters'}</span>
        <span><i className="seg-lane" />lane</span>
        <span><i className="seg-meta" />meta</span>
        <span><i className="seg-comp" />team comp</span>
        {step?.action === 'pick' && <span><i className="seg-synergy" />pro duo</span>}
        <span><i className="seg-risk" />risk</span>
      </div>
    </article>
  )
}
