import type { Step, Suggestion } from '../api'
import { headline, type NameOf } from '../evidence'
import { pickRun } from '../draft'
import type { DraftFormat } from '../api'

export interface Commentary {
  text: string | null
  loading: boolean
  error: string | null
}

interface Props {
  format: DraftFormat
  step: Step | null
  top: Suggestion | undefined
  nameOf: NameOf
  commentary: Commentary
  onLock: () => void
  onAsk: () => void
  canAsk: boolean
  done: boolean // the draft is finished
  loading: boolean // waiting for the engine's answer to the latest move
}

export function SakiCard({ format, step, top, nameOf, commentary, onLock, onAsk, canAsk, done, loading }: Props) {
  if (done) {
    return (
      <article className="panel cut saki" aria-label="Saki's commentary">
        <SakiHeader sub="DRAFT COMPLETE" />
        <p className="saki-big">Draft locked. Run it back with <b>New draft</b>, or undo a step to try another line.</p>
      </article>
    )
  }
  if (loading || !step || !top) {
    return (
      <article className="panel cut saki" aria-label="Saki's commentary" aria-busy="true">
        <SakiHeader sub="READING THE DRAFT…" />
        <p className="saki-big muted">Saki is reading the draft…</p>
      </article>
    )
  }
  const run = pickRun(format, step.index)
  const sub = `${step.side} side · ${step.action}${run.of > 1 ? ` ${run.nth} of ${run.of}` : ''}${step.simultaneous ? ' · blind' : ''}`.toUpperCase()
  const h = headline(top, step.action, nameOf)

  return (
    <article className="panel cut saki" aria-label="Saki's commentary">
      <SakiHeader sub={sub} />
      {/* The headline comes straight from the engine: always exact. */}
      <p className="saki-big">
        {h.verb} <mark className={`hl side-${step.side}`}>{top.name}</mark>: {h.fact}.
      </p>
      {/* The commentary comes from the LLM, grounded in the engine's facts. */}
      <div className="saki-text" aria-live="polite">
        {commentary.loading && <p className="muted">Saki is thinking…</p>}
        {!commentary.loading && commentary.error && <p className="muted">{commentary.error}</p>}
        {!commentary.loading && !commentary.error && commentary.text && <p>{commentary.text}</p>}
        {!commentary.loading && !commentary.error && !commentary.text && canAsk && (
          <p className="muted">Want the full read? Ask Saki to talk you through the options.</p>
        )}
      </div>
      <div className="saki-actions">
        <button type="button" className={`btn btn-primary cut-sm bg-${step.side}`} onClick={onLock}>
          {step.action === 'pick' ? 'LOCK IN' : 'BAN'} {top.name.toUpperCase()}
        </button>
        {canAsk && !commentary.text && (
          <button type="button" className="btn btn-ghost cut-sm" onClick={onAsk} disabled={commentary.loading}>
            ASK SAKI
          </button>
        )}
      </div>
    </article>
  )
}

function SakiHeader({ sub }: { sub: string }) {
  return (
    <div className="saki-head">
      <div className="hex saki-avatar" aria-hidden="true">S</div>
      <div>
        <div className="panel-title">SAKI <span className="muted">// COACH</span></div>
        <div className="muted small saki-sub">{sub}</div>
      </div>
    </div>
  )
}
