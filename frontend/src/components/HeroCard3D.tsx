import type { PointerEvent } from 'react'
import { useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import { DepthPortrait, type Look } from './DepthPortrait'
import { Portrait } from './Portrait'

const MAX_TILT = 14 // degrees at the card's edge

/**
 * A hero card that tilts towards the mouse, or follows a finger. Its layers (portrait, frame,
 * name) sit at different depths, so they slide against each other as it turns. All CSS 3D.
 * The pointer position goes straight into CSS variables: no React re-render on every move.
 * Decoration only: the page's heading and facts carry the same words, so it's aria-hidden.
 */
export function HeroCard3D({ slug, name, role }: { slug: string; name: string; role: string }) {
  const card = useRef<HTMLDivElement>(null)
  const look = useRef<Look>({ x: 0, y: 0, wake: () => {} })
  const reduce = useReducedMotion()

  const tilt = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || !card.current) return
    // Measure the still wrapper, not the tilting card, or the tilt would feed back into itself.
    const box = e.currentTarget.getBoundingClientRect()
    const at = (v: number) => Math.min(1, Math.max(-1, v * 2 - 1)) // -1 at one edge, 1 at the other
    const x = at((e.clientX - box.left) / box.width)
    const y = at((e.clientY - box.top) / box.height)
    const css = card.current.style
    css.setProperty('--ry', `${x * MAX_TILT}deg`)
    css.setProperty('--rx', `${-y * MAX_TILT}deg`)
    css.setProperty('--gx', `${x * 25}%`)
    css.setProperty('--gy', `${y * 25}%`)
    card.current.dataset.active = ''
    Object.assign(look.current, { x, y })
    look.current.wake()
  }
  const rest = () => {
    if (!card.current) return
    card.current.removeAttribute('style')
    delete card.current.dataset.active
    Object.assign(look.current, { x: 0, y: 0 })
    look.current.wake()
  }

  return (
    <div className="card3d" aria-hidden="true" onPointerDown={tilt} onPointerMove={tilt} onPointerUp={(e) => { if (e.pointerType !== 'mouse') rest() }} onPointerLeave={rest} onPointerCancel={rest}>
      <div className="card3d-body" ref={card}>
        <div className="card3d-art">
          <Portrait slug={slug} name={name} className="card3d-img" />
          {!reduce && <DepthPortrait slug={slug} look={look} />}
          <span className="card3d-shine" />
        </div>
        <span className="card3d-frame" />
        <span className="card3d-label">
          <span className="card3d-role">{role.toUpperCase()}</span>
          <span className="card3d-name">{name.toUpperCase()}</span>
        </span>
      </div>
    </div>
  )
}
