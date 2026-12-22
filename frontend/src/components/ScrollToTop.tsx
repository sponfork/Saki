import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

/**
 * The router swaps pages without a real page load, so the browser keeps the old scroll
 * position. On every URL change (not the first load), jump to the top and move keyboard
 * and screen-reader focus to the new page's <h1> (it has tabIndex={-1} so it can take focus).
 */
export function ScrollToTop() {
  const { pathname } = useLocation()
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    // Wait for the old page's 120 ms fade-out, so it doesn't visibly jump to the top first.
    const focus = () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    const t1 = window.setTimeout(() => { window.scrollTo(0, 0); focus() }, 130)
    // The heading may only appear once data loads: try again a little later, unless the visitor
    // is already somewhere (stealing focus from the hero search would eat what they type).
    const t2 = window.setTimeout(() => { if (document.activeElement === document.body) focus() }, 500)
    return () => { window.clearTimeout(t1); window.clearTimeout(t2) }
  }, [pathname])
  return null
}
