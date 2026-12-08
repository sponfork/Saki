import * as m from 'motion/react-m'
import { useReducedMotion } from 'motion/react'
import type { DraftFormat } from '../api'
import { phases } from '../draft'

interface Props {
  format: DraftFormat
  index: number // current step (== number of choices made)
}

export function Timeline({ format, index }: Props) {
  const step = format.steps[index]
  const reduce = useReducedMotion()
  return (
    <section className="timeline" aria-label="Draft progress">
      <div className="timeline-now" aria-live="polite">
        <div className="eyebrow">
          STEP <span className="num">{Math.min(index + 1, format.steps.length)}</span> OF {format.steps.length}
        </div>
        {step ? (
          // Keyed on the step: each new turn slides in from its own side of the board.
          <m.div
            key={index}
            className={`timeline-turn side-${step.side}`}
            initial={reduce ? false : { opacity: 0, x: step.side === 'blue' ? -12 : 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            {step.side.toUpperCase()} SIDE · {step.action.toUpperCase()}
          </m.div>
        ) : (
          <div className="timeline-turn">DRAFT COMPLETE</div>
        )}
      </div>
      {phases(format).map((p) => {
        const active = index >= p.start && index < p.start + p.steps.length
        return (
          <div key={p.start} className={`phase ${active ? 'phase-active' : ''}`}>
            <div className="phase-label">{p.label}</div>
            <div className="ticks" aria-hidden="true">
              {p.steps.map((s, j) => {
                const i = p.start + j
                const state = i < index ? 'done' : i === index ? 'now' : 'todo'
                return <div key={i} className={`tick tick-${s.action} side-${s.side} tick-${state}`} />
              })}
            </div>
          </div>
        )
      })}
    </section>
  )
}
