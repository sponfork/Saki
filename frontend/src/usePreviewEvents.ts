import { useEffect, useRef } from 'react'
import type { FocusEvent, MouseEvent, PointerEvent } from 'react'

const HOVER_MS = 80 // skip heroes the mouse only passes over
const LEAVE_MS = 150 // crossing the gap between two heroes doesn't blink
const HOLD_MS = 350
const HOLD_SLOP = 10 // px a finger may drift before it counts as scrolling

// One timer shared by the grid and the why rows: moving from one to the other must cancel the
// first one's "mouse left" countdown, or it would close the preview the second just opened.
let timer: number | undefined
const cancel = () => window.clearTimeout(timer)
const later = (ms: number, run: () => void) => { cancel(); timer = window.setTimeout(run, ms) }

// Where the mouse really is. While you type in the search box the grid reshuffles under a mouse
// that isn't moving, and the browser reports that as entering a hero. That isn't pointing at it.
let mouse = { x: -1, y: -1 }
const trackMouse = (e: globalThis.PointerEvent) => { if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY } }
const isResting = (e: PointerEvent) =>
  document.activeElement instanceof HTMLInputElement && e.clientX === mouse.x && e.clientY === mouse.y

/** held: opened by a long press, so it stays until closed or picked. */
export type OnPreview = (slug: string | null, held?: boolean) => void

const slugOf = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-slug]')?.dataset.slug ?? null

/**
 * Preview heroes inside a container: mouse hover, keyboard focus, or a long press on touch.
 * Spread the result on the container and put data-slug on each hero. One set of listeners on the
 * parent (event delegation) instead of six on each of the 134 heroes. A normal tap or click is
 * never delayed: this only watches.
 */
export function usePreviewEvents(onPreview: OnPreview) {
  const press = useRef({ x: 0, y: 0, touch: false, held: false })
  const skipped = useRef(false) // a resting mouse is over a hero we haven't previewed
  useEffect(() => {
    window.addEventListener('pointermove', trackMouse)
    return () => { cancel(); window.removeEventListener('pointermove', trackMouse) }
  }, [])

  return {
    onPointerOver(e: PointerEvent) {
      if (e.pointerType !== 'mouse') return
      const slug = slugOf(e.target)
      skipped.current = isResting(e)
      if (skipped.current) return
      if (slug) later(HOVER_MS, () => onPreview(slug))
      else later(LEAVE_MS, () => onPreview(null))
    },
    onPointerLeave(e: PointerEvent) {
      if (e.pointerType === 'mouse') later(LEAVE_MS, () => onPreview(null))
    },
    onFocus(e: FocusEvent) {
      const slug = slugOf(e.target)
      // :focus-visible is only true for keyboard focus, so a tap doesn't count.
      if (slug && e.target.matches(':focus-visible')) { cancel(); onPreview(slug) }
    },
    onBlur(e: FocusEvent) {
      if (slugOf(e.target)) later(LEAVE_MS, () => onPreview(null))
    },
    onPointerDown(e: PointerEvent) {
      const touch = e.pointerType !== 'mouse'
      press.current = { x: e.clientX, y: e.clientY, touch, held: false }
      const slug = slugOf(e.target)
      if (touch && slug) later(HOLD_MS, () => { press.current.held = true; onPreview(slug, true) })
    },
    onPointerMove(e: PointerEvent) {
      if (e.pointerType === 'mouse' && skipped.current && !isResting(e)) {
        skipped.current = false
        const slug = slugOf(e.target)
        if (slug) later(HOVER_MS, () => onPreview(slug))
      }
      const p = press.current
      if (p.touch && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > HOLD_SLOP) cancel()
    },
    onPointerUp(e: PointerEvent) { if (e.pointerType !== 'mouse') cancel() },
    onPointerCancel(e: PointerEvent) { if (e.pointerType !== 'mouse') cancel() },
    onContextMenu(e: MouseEvent) {
      if (press.current.touch && slugOf(e.target)) e.preventDefault()
    },
    onClickCapture(e: MouseEvent) {
      cancel()
      // Lifting the finger after a hold also fires a click: that one must not pick the hero.
      // (detail is 0 for keyboard clicks, which always count.)
      if (press.current.held && e.detail > 0) { e.preventDefault(); e.stopPropagation() }
      press.current.held = false
    },
  }
}
