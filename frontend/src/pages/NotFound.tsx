import { useEffect } from 'react'
import { Link } from 'react-router'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'

export function NotFound() {
  useEffect(() => { document.title = 'Page not found · Saki' }, [])
  return (
    <div className="app page">
      <SiteHeader />
      <main className="hero-page">
        <h1 className="page-title" tabIndex={-1}>PAGE NOT FOUND</h1>
        <p className="muted">There's nothing at this address.</p>
        <p><Link to="/draft">Go to the draft board</Link> or <Link to="/heroes">browse heroes</Link>.</p>
      </main>
      <SiteFooter />
    </div>
  )
}
