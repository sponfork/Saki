import type { Step, Suggestion } from '../api'
import { evidenceLine, splitFactors, type NameOf } from '../evidence'
import { Portrait } from './Portrait'

const PX_PER_POINT = 16
const FACTOR_CLASS: Record<string, string> = {
  counters: 'seg-counter', threat: 'seg-counter',
  lane: 'seg-lane', enemy_lane: 'seg-lane',
  meta: 'seg-meta',
}

interface Props {
  step: Step | null
  suggestions: Suggestion[]
  nameOf: NameOf
  onPick: (slug: string) => void
}

export function WhyPicks({ step, suggestions, nameOf, onPick }: Props) {
  return (
    <article className="panel cut why" aria-label="Why these picks">
      <div className="panel-head">
        <h2 className="panel-title">WHY THESE {step?.action === 'ban' ? 'BANS' : 'PICKS'}</h2>
        <span className="muted small">tap a row to {step?.action === 'ban' ? 'ban' : 'pick'}</span>
      </div>
      {suggestions.slice(0, 3).map((s, i) => {
        const { gains, risks } = splitFactors(s)
        const lines = s.evidence.map((e) => evidenceLine(e, nameOf)).filter(Boolean)
        const meta = s.evidence.find((e) => e.type === 'meta')
        return (
          <button key={s.slug} type="button" className={`why-row cut-sm ${i === 0 ? 'why-top' : ''}`} onClick={() => onPick(s.slug)}
            aria-label={`${step?.action === 'ban' ? 'Ban' : 'Pick'} ${s.name}, score ${s.score.toFixed(2)}`}>
            <span className="why-main">
              <Portrait slug={s.slug} name={s.name} className="why-portrait cut-sm" />
              <span className="why-name">
                <span className="why-title">{String(i + 1).padStart(2, '0')} {s.name.toUpperCase()}</span>
                {meta && <span className="muted small">{meta.win_rate?.toFixed(1)}% ranked WR · {Math.round((meta.pro_presence ?? 0) * 100)}% MPL presence</span>}
              </span>
              <span className="why-score num">{s.score.toFixed(2)}</span>
            </span>
            <span className="bar" aria-hidden="true">
              <span className="bar-neg">
                {risks.map(([k, v]) => <span key={k} className="seg seg-risk" style={{ width: v * PX_PER_POINT }} />)}
              </span>
              <span className="bar-zero" />
              <span className="bar-pos">
                {gains.map(([k, v]) => <span key={k} className={`seg ${FACTOR_CLASS[k] ?? 'seg-meta'}`} style={{ width: v * PX_PER_POINT }} />)}
              </span>
            </span>
            <span className="why-lines small">{lines.join(' · ')}</span>
          </button>
        )
      })}
      <div className="legend small">
        <span><i className="seg-counter" />{step?.action === 'ban' ? 'threat' : 'counters'}</span>
        <span><i className="seg-lane" />lane</span>
        <span><i className="seg-meta" />meta</span>
        <span><i className="seg-risk" />risk</span>
      </div>
    </article>
  )
}
