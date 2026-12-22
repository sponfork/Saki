import type { DraftFormat, Hero, Side, Step, Suggestion } from '../api'
import * as m from 'motion/react-m'
import { heroesFor } from '../draft'
import { assignLanes, LANES, type Lane } from '../lanes'

interface Props {
  format: DraftFormat
  choices: string[]
  step: Step | null
  top: Suggestion | undefined
  heroes: Map<string, Hero>
}

function teamLanes(slugs: string[], heroes: Map<string, Hero>) {
  return assignLanes(slugs.map((s) => ({ slug: s, lanes: heroes.get(s)?.lanes ?? [] })))
}

export function LaneBoard({ format, choices, step, top, heroes }: Props) {
  const lanes: Record<Side, Partial<Record<Lane, string>>> = {
    blue: teamLanes(heroesFor(format, choices, 'blue', 'pick'), heroes),
    red: teamLanes(heroesFor(format, choices, 'red', 'pick'), heroes),
  }

  // Where would Saki's top pick go? Re-assign with it added and see which lane it lands in.
  let hint: { side: Side; lane: Lane } | null = null
  if (step?.action === 'pick' && top) {
    const withTop = teamLanes([...heroesFor(format, choices, step.side, 'pick'), top.slug], heroes)
    const lane = LANES.find((l) => withTop[l] === top.slug)
    if (lane) hint = { side: step.side, lane }
  }

  const cell = (side: Side, lane: Lane) => {
    const slug = lanes[side][lane]
    if (hint && hint.side === side && hint.lane === lane && !slug) {
      return <div className={`lane-cell cut-sm lane-hint side-${side}`}>{heroes.get(top!.slug)?.name}?</div>
    }
    if (slug) {
      return (
        <m.div key={slug} className={`lane-cell cut-sm lane-filled bg-${side}`}
          initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}>
          {heroes.get(slug)?.name}
        </m.div>
      )
    }
    return <div className="lane-cell cut-sm lane-open"><span aria-hidden="true">—</span><span className="sr-only">open</span></div>
  }

  return (
    <article className="panel cut lanes" aria-label="Lane board">
      <h2 className="panel-title">LANE BOARD</h2>
      <div className="lane-grid">
        <span />
        <span className="eyebrow side-blue">BLUE</span>
        <span className="eyebrow side-red">RED</span>
        {LANES.map((lane) => (
          <div key={lane} className="lane-row">
            <span className="lane-name">{lane.toUpperCase()}</span>
            {cell('blue', lane)}
            {cell('red', lane)}
          </div>
        ))}
      </div>
      <p className="muted small">Dual-lane heroes count for either lane. Saki keeps every lane covered.</p>
    </article>
  )
}
