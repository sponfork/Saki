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
    window.scrollTo(0, 0)
    // The heading may only appear once data loads: try now and again shortly after.
    const focus = () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    focus()
    const t = window.setTimeout(focus, 400)
    return () => window.clearTimeout(t)
  }, [pathname])
  return null
}
