import type { DraftFormat, Hero, Side, Step } from '../api'
import { heroesFor, SKIP, slotCount } from '../draft'
import { Portrait } from './Portrait'

interface Props {
  format: DraftFormat
  choices: string[]
  step: Step | null
  heroes: Map<string, Hero>
}

function Team({ side, format, choices, step, heroes }: Props & { side: Side }) {
  const picks = heroesFor(format, choices, side, 'pick')
  const bans = heroesFor(format, choices, side, 'ban')
  const pickSlots = Array.from({ length: 5 }, (_, i) => picks[i])
  const banSlots = Array.from({ length: slotCount(format, side, 'ban') }, (_, i) => bans[i])
  const picking = step?.side === side && step.action === 'pick'
  const banning = step?.side === side && step.action === 'ban'

  return (
    <div className={`team team-${side}`}>
      <div className={`team-label side-${side}`}>{side.toUpperCase()} SIDE</div>
      <ol className="pick-slots" aria-label={`${side} picks`}>
        {pickSlots.map((slug, i) => {
          const hero = slug ? heroes.get(slug) : undefined
          const active = picking && i === picks.length
          return (
            <li key={i} className="pick-slot">
              <div className={`hex pick-hex ${hero ? `filled side-${side}` : ''} ${active ? 'active' : ''}`}>
                <Portrait slug={slug} name={hero?.name} className="hex-img" />
              </div>
              <div className="pick-name">{hero ? hero.name : active ? 'PICKING' : '—'}</div>
            </li>
          )
        })}
      </ol>
      <div className="bans">
        <span className="eyebrow">BANS</span>
        <ul className="ban-slots" aria-label={`${side} bans`}>
          {banSlots.map((slug, i) => {
            const hero = slug ? heroes.get(slug) : undefined
            const active = banning && i === bans.length
            const skipped = slug === SKIP
            const label = hero ? `${hero.name} banned` : skipped ? 'no ban' : 'open ban'
            return (
              <li key={i} className={`cut-sm ban ${hero ? 'ban-filled' : ''} ${skipped ? 'ban-skipped' : ''} ${active ? 'active' : ''}`} title={label}>
                {hero ? <Portrait slug={hero.slug} name={hero.name} className="ban-img" /> : skipped ? '—' : ''}
                <span className="sr-only">{label}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

export function FaceOff(props: Props) {
  return (
    <section className="faceoff" aria-label="Teams">
      <Team side="blue" {...props} />
      <div className="vs" aria-hidden="true">
        <div className="vs-mark"><span className="side-blue">V</span><span className="side-red">S</span></div>
        <div className="eyebrow">{props.format.name.toUpperCase()}</div>
      </div>
      <Team side="red" {...props} />
    </section>
  )
}
