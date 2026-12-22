import * as m from 'motion/react-m'
import { useReducedMotion } from 'motion/react'
import type { DraftFormat, Hero, Side, Step } from '../api'
import { heroesFor, SKIP, slotCount } from '../draft'
import type { EdgeChip } from '../preview'
import { Portrait } from './Portrait'

interface Props {
  format: DraftFormat
  choices: string[]
  step: Step | null
  heroes: Map<string, Hero>
  chips: Map<string, EdgeChip> // drafted hero -> its matchup with the previewed hero
}

const HEX = 'inset(0 round 11px)' // rounded card (was a hexagon before the Arena look)

/**
 * Signature moment #1: a hero locking into its hex. The portrait settles from slightly
 * too big, and a flash of the team colour bursts outward. The pick is already made when
 * this plays: the animation only decorates it. Keyed on the slug, so it plays once per pick.
 */
function LockedPortrait({ slug, name }: { slug: string; name: string }) {
  const reduce = useReducedMotion()
  return (
    <m.div
        key={slug}
        style={{ width: '100%', height: '100%', clipPath: HEX }}
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.25 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 520, damping: 30 }}
      >
      <Portrait slug={slug} name={name} className="hex-img" />
    </m.div>
  )
}

/** The burst of team colour around a fresh pick. Lives outside the hex so it isn't clipped. */
function LockFlash({ slug, side }: { slug: string; side: Side }) {
  const reduce = useReducedMotion()
  if (reduce) return null
  return (
    <m.span
      key={`flash-${slug}`}
      className={`hex-flash side-${side}`}
      style={{ clipPath: HEX }}
      initial={{ opacity: 0.8, scale: 1 }}
      animate={{ opacity: 0, scale: 1.35 }}
      transition={{ duration: 0.32, ease: 'easeOut' }}
      aria-hidden="true"
    />
  )
}

/** Signature moment #2: the ban slams in, then the red slash draws across it. */
function BannedPortrait({ slug, name }: { slug: string; name: string }) {
  const reduce = useReducedMotion()
  return (
    <>
      <m.span
        key={slug}
        style={{ display: 'block', width: '100%', height: '100%' }}
        initial={reduce ? false : { opacity: 0, scale: 1.4 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 700, damping: 26 }}
      >
        <Portrait slug={slug} name={name} className="ban-img" />
      </m.span>
      <m.span
        key={`slash-${slug}`}
        className="ban-slash"
        initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }}
        animate={{ clipPath: 'inset(0 0% 0 0)' }}
        transition={{ duration: 0.18, ease: 'easeOut', delay: 0.08 }}
        aria-hidden="true"
      />
    </>
  )
}

function Team({ side, format, choices, step, heroes, chips }: Props & { side: Side }) {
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
          const chip = slug ? chips.get(slug) : undefined
          return (
            <li key={i} className="pick-slot">
              <span className={`pick-glow ${hero ? `side-${side}` : ''}`}>
                <div className={`hex pick-hex ${hero ? `filled side-${side}` : ''} ${active ? 'active' : ''}`}>
                  {hero ? <LockedPortrait key={hero.slug} slug={hero.slug} name={hero.name} /> : <span className="slot-num" aria-hidden="true">{side === 'blue' ? 'B' : 'R'}{i + 1}</span>}
                </div>
                {hero && <LockFlash key={hero.slug} slug={hero.slug} side={side} />}
                {chip && (
                  <span key={chip.label} className={`edge-chip num ${chip.good ? '' : 'edge-chip-bad'}`}>
                    <span aria-hidden="true">{chip.text}</span><span className="sr-only">{chip.label}</span>
                  </span>
                )}
              </span>
              <div className={`pick-name ${hero ? 'is-filled' : ''} ${active ? 'is-active' : ''}`}>{hero ? hero.name : active ? 'PICKING' : '\u00a0'}</div>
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
                {hero ? <BannedPortrait key={hero.slug} slug={hero.slug} name={hero.name} /> : skipped ? '—' : ''}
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
    <section className="faceoff" aria-label="Teams" data-turn={props.step?.side ?? 'none'}>
      <Team side="blue" {...props} />
      <div className="vs" aria-hidden="true">
        <div className="vs-mark"><span className="side-blue">V</span><span className="side-red">S</span></div>
        <div className="eyebrow">{props.format.name.toUpperCase()}</div>
      </div>
      <Team side="red" {...props} />
    </section>
  )
}
