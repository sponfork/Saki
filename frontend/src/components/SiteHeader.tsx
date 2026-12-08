import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

/** Wordmark + page links. `children` holds page-specific controls (format chips, undo...). */
export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="brand">
        <NavLink to="/" className="wordmark" aria-label="Saki draft home">
          SAKI<span className="side-blue">//</span><span className="side-red">DRAFT</span>
        </NavLink>
        <span className="muted small tagline">Your MLBB draft coach</span>
        <nav className="site-nav" aria-label="Pages">
          <NavLink to="/" end className="nav-link">DRAFT</NavLink>
          <NavLink to="/heroes" className="nav-link">HEROES</NavLink>
        </nav>
      </div>
      {children}
    </header>
  )
}
