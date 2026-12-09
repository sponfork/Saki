import * as m from 'motion/react-m'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError, getHero, type HeroProfile } from '../api'
import { Portrait } from '../components/Portrait'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'

const MIN_PICKS_FOR_RATE = 3 // fewer MPL picks than this: show the record, not a percentage

// What we loaded, tagged with the slug it belongs to. If the URL's slug differs,
// the data is stale and we show "Loading…" (derived during render, no extra setState).
type Loaded = { slug: string; hero: HeroProfile | null; error: string | null }

/** /hero/:slug: one hero's facts, counters and pro duos. Every number comes from the data files. */
export function HeroPage() {
  const { slug = '' } = useParams()
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getHero(slug, ctrl.signal)
      .then((hero) => {
        setLoaded({ slug, hero, error: null })
        document.title = `${hero.name} · Saki`
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return
        const notFound = e instanceof ApiError && e.status === 404
        setLoaded({ slug, hero: null, error: notFound ? 'No hero with that name.' : "Can't reach the Saki API." })
        document.title = `${notFound ? 'Hero not found' : 'Error'} · Saki`
      })
    return () => ctrl.abort()
  }, [slug])

  const current = loaded?.slug === slug ? loaded : null
  const hero = current?.hero
  const rate = hero && hero.pro.picks >= MIN_PICKS_FOR_RATE ? `${Math.round((100 * hero.pro.wins) / hero.pro.picks)}%` : '—'

  return (
    <div className="app page">
      <SiteHeader />
      <main className="hero-page">
        <Link to="/heroes" className="small">← All heroes</Link>
        {current?.error && (
          <>
            <h1 className="page-title" tabIndex={-1}>{current.error.startsWith('No hero') ? 'HERO NOT FOUND' : 'COULD NOT LOAD'}</h1>
            <div className="alert" role="alert">{current.error}</div>
          </>
        )}
        {!current && <p className="muted" aria-live="polite">Loading…</p>}
        {hero && (
          <>
            <section className="hero-head" aria-labelledby="hero-name">
              <div className="hero-banner" aria-hidden="true" style={{ backgroundImage: `url(/portraits/${hero.slug}.jpg)` }} />
              <div className="hex hero-head-art"><Portrait slug={hero.slug} name={hero.name} className="hex-img" /></div>
              <div>
                <h1 id="hero-name" className="page-title" tabIndex={-1}>{hero.name.toUpperCase()}</h1>
                {hero.title && <p className="muted hero-title">{hero.title}</p>}
                <dl className="facts">
                  <div><dt className="eyebrow">ROLE</dt><dd>{hero.roles.join(' / ')}</dd></div>
                  <div><dt className="eyebrow">LANE</dt><dd>{hero.lanes.join(' / ')}</dd></div>
                  <div><dt className="eyebrow">RANKED WIN RATE</dt><dd className="num">{hero.win_rate}%</dd></div>
                  <div>
                    <dt className="eyebrow">MPL PICK / BAN</dt>
                    <dd className="num">{hero.pro.picks} / {hero.pro.bans} <span className="muted small">of {hero.pro.games} games</span></dd>
                  </div>
                  <div>
                    <dt className="eyebrow">MPL RECORD</dt>
                    <dd className="num">{hero.pro.wins}W {hero.pro.picks - hero.pro.wins}L <span className="muted small">({rate})</span></dd>
                  </div>
                </dl>
              </div>
            </section>

            <section className="panels hero-panels">
              <EdgeList title="STRONG AGAINST" hint={`Top heroes ${hero.name} wins more often against (ranked).`} rows={hero.strong_against} sign="+" />
              <EdgeList title="COUNTERED BY" hint={`Top heroes that win more often against ${hero.name} (ranked).`} rows={hero.countered_by} sign="−" />
              <div className="panel">
                <div className="panel-head"><h2 className="panel-title">PRO DUOS</h2></div>
                <p className="muted small">
                  Top heroes picked on the same team as {hero.name} in MPL (2+ games), with that team's record.
                  Small samples: read as "seen together", not proven synergy.
                </p>
                {hero.duos.length ? (
                  <ol className="edge-list">
                    {hero.duos.map((d) => (
                      <li key={d.slug}>
                        <Link to={`/hero/${d.slug}`}>{d.name}</Link>
                        <span className="num">{d.wins}W {d.games - d.wins}L</span>
                        <span className="mini-bar" aria-hidden="true">
                          <Grow className="mini-good" width={`${(100 * d.wins) / d.games}%`} />
                          <Grow className="mini-loss" width={`${(100 * (d.games - d.wins)) / d.games}%`} />
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="muted">Not picked together with any hero in 2+ MPL games yet.</p>}
              </div>
            </section>
            <Link to="/draft" className="btn btn-ghost cut-sm draft-cta">OPEN THE DRAFT BOARD</Link>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}

interface EdgeProps {
  title: string
  hint: string
  rows: { slug: string; name: string; edge_pp: number }[]
  sign: '+' | '−'
}

function EdgeList({ title, hint, rows, sign }: EdgeProps) {
  const max = Math.max(...rows.map((r) => Math.abs(r.edge_pp)), 1)
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-title">{title}</h2></div>
      <p className="muted small">{hint} Numbers are win-rate points (pp).</p>
      {rows.length ? (
        <ol className="edge-list">
          {rows.map((r) => (
            <li key={r.slug}>
              <Link to={`/hero/${r.slug}`}>{r.name}</Link>
              <span className="num">{sign}{Math.abs(r.edge_pp).toFixed(1)} pp</span>
              <span className="mini-bar" aria-hidden="true">
                <Grow className={sign === '+' ? 'mini-good' : 'mini-bad'} width={`${(100 * Math.abs(r.edge_pp)) / max}%`} />
              </span>
            </li>
          ))}
        </ol>
      ) : <p className="muted">No measured matchups.</p>}
    </div>
  )
}

/** A bar that grows from the left when the list appears (scaleX: transform only). */
function Grow({ className, width }: { className: string; width: number | string }) {
  return (
    <m.span
      className={className}
      style={{ width }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    />
  )
}
