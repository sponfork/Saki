import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getFormats, getHeroes } from '../api'
import { Portrait } from '../components/Portrait'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { EXAMPLE, exampleScore, FORMAT_COUNT, HERO_COUNT, PRO_GAMES, PRO_SOURCE } from '../home'

// A few faces for the hero section's avatar stack (decorative).
const ROSTER = ['ling', 'kagura', 'gusion', 'lunox', 'khufra']

const STEPS = [
  ['01', 'PICK YOUR FORMAT', 'Tournament (MPL) or Ranked. Turn order, ban count and pick phases follow the real rules, so the board matches your lobby.'],
  ['02', 'DRAFT MOVE BY MOVE', 'Tap heroes as they are banned and picked. After every move Saki ranks the best options for the side on the clock.'],
  ['03', 'SEE WHY IT WORKS', 'Each suggestion splits into counter, lane and meta points with the evidence behind them. Press Ask Saki for a coach’s read.'],
]

/** A side of the example draft: two picked heroes, then three empty slots. */
function ExampleSide({ side, heroes, names }: { side: 'blue' | 'red'; heroes: string[]; names: Map<string, string> }) {
  return (
    <div className="ex-side">
      <span className={`ex-side-label side-${side}`}>{side.toUpperCase()} SIDE</span>
      <div className="ex-slots">
        {[0, 1, 2, 3, 4].map((i) => {
          const slug = heroes[i]
          const name = slug ? names.get(slug) ?? slug : undefined
          return (
            <div key={i} className={`ex-slot ${slug ? `ex-slot-${side}` : ''}`} title={name}>
              {slug && <Portrait slug={slug} name={name} className="ex-portrait" />}
              {name && <span className="sr-only">{name}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** /: what Saki is, an example of it at work, and the way into the draft board. */
export function Home() {
  // Counts start from the committed data (checked in home.test.ts) and update from the API.
  const [heroCount, setHeroCount] = useState(HERO_COUNT)
  const [formatCount, setFormatCount] = useState(FORMAT_COUNT)
  const [names, setNames] = useState(new Map<string, string>())

  useEffect(() => {
    document.title = 'Saki · MLBB draft coach'
    getHeroes().then((h) => { setHeroCount(h.length); setNames(new Map(h.map((x) => [x.slug, x.name]))) }).catch(() => {})
    getFormats().then((f) => setFormatCount(f.filter((x) => !x.test).length)).catch(() => {})
  }, [])

  const { counter, lane, meta } = EXAMPLE.factors
  const score = exampleScore()
  const pickName = names.get(EXAMPLE.pick) ?? 'Chou'
  const stats: [string, string][] = [
    [heroCount.toString(), 'HEROES WITH COUNTER DATA'],
    [PRO_GAMES.toString(), `PRO GAMES · ${PRO_SOURCE}`],
    [formatCount.toString(), 'DRAFT FORMATS'],
    ['0', 'ACCOUNTS NEEDED'],
  ]

  return (
    <div className="app page home">
      <SiteHeader>
        <Link to="/draft" className="btn btn-brand cut-sm home-nav-cta">START A DRAFT</Link>
      </SiteHeader>

      <main>
        <section className="home-hero cut" aria-labelledby="home-title">
          <div className="home-copy">
            <p className="home-eyebrow"><i aria-hidden="true" />MLBB DRAFT COACH · FREE · NO SIGN-UP</p>
            <h1 id="home-title" className="home-title" tabIndex={-1}>
              WIN THE DRAFT <span className="grad-text">BEFORE MINUTE ONE.</span>
            </h1>
            <p className="home-lede">
              Saki follows every pick and ban as it happens and ranks your best next move, scored from ranked
              counter win rates, lane fit and pro play. Every point is shown, so you learn why a pick works, not
              just what to pick.
            </p>
            <div className="home-ctas">
              <Link to="/draft" className="btn btn-brand cut-sm home-btn">START A DRAFT</Link>
              <Link to="/heroes" className="btn btn-ghost cut-sm home-btn">BROWSE HEROES</Link>
            </div>
            <div className="home-proof">
              <div className="avatar-stack" aria-hidden="true">
                {ROSTER.map((slug) => <Portrait key={slug} slug={slug} name={names.get(slug) ?? slug} className="avatar" />)}
              </div>
              <p className="home-note">
                {heroCount} heroes with ranked counter data. Tournament (MPL) and Ranked (Mythic, 10 bans) turn orders built in.
              </p>
            </div>
          </div>

          <figure className="ex-card cut" aria-label="Example draft: Saki's suggestion mid-draft">
            <div className="ex-head">
              <span className="eyebrow">EXAMPLE DRAFT</span>
              <span className="eyebrow side-blue">PICK 5 OF 10 · BLUE ON THE CLOCK</span>
            </div>
            <div className="ex-timeline" aria-hidden="true">
              {Array.from({ length: EXAMPLE.total }, (_, i) => {
                const done = EXAMPLE.done[i]
                const cls = done ? `ex-step-${done === 'b' ? 'blue' : 'red'}${i < 6 ? ' ex-step-ban' : ''}` : i === EXAMPLE.done.length ? 'ex-step-now' : ''
                return <span key={i} className={`ex-step ${cls}`} />
              })}
            </div>
            <div className="ex-faceoff">
              <ExampleSide side="blue" heroes={EXAMPLE.blue} names={names} />
              <span className="ex-vs" aria-hidden="true">VS</span>
              <ExampleSide side="red" heroes={EXAMPLE.red} names={names} />
            </div>
            <div className="ex-suggest">
              <span className="eyebrow">SAKI SUGGESTS</span>
              <div className="ex-pick">
                <div className="ex-pick-name">
                  <span className="eyebrow side-blue">LOCK IN</span>
                  <strong>{pickName.toUpperCase()}</strong>
                </div>
                <span className="ex-score num">+{score.toFixed(1)}</span>
              </div>
              <div className="ex-bar" aria-hidden="true">
                <span className="seg-counter" style={{ flexGrow: counter }} />
                <span className="seg-lane" style={{ flexGrow: lane }} />
                <span className="seg-meta" style={{ flexGrow: meta }} />
              </div>
              <div className="legend small num">
                <span><i className="seg-counter" />COUNTER +{counter.toFixed(1)}</span>
                <span><i className="seg-lane" />LANE +{lane.toFixed(1)}</span>
                <span><i className="seg-meta" />META +{meta.toFixed(1)}</span>
              </div>
              <p className="ex-note">{EXAMPLE.note}</p>
            </div>
          </figure>
        </section>

        <section className="home-stats" aria-label="Saki in numbers">
          {stats.map(([n, l], i) => (
            <div key={l} className="home-stat cut">
              <span className={`home-stat-num num ${['side-blue', 'side-red', 'brand-text', 'gold-text'][i]}`}>{n}</span>
              <span className="eyebrow">{l}</span>
            </div>
          ))}
        </section>

        <section className="home-section" aria-labelledby="how-title">
          <p className="eyebrow brand-text">HOW IT WORKS</p>
          <h2 id="how-title" className="home-h2">Three steps from lobby to lock-in.</h2>
          <ol className="home-steps">
            {STEPS.map(([n, t, b]) => (
              <li key={n} className="panel home-step">
                <span className="home-step-num grad-text" aria-hidden="true">{n}</span>
                <h3 className="home-step-title">{t}</h3>
                <p>{b}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="home-principle panel" aria-labelledby="principle-title">
          <h2 id="principle-title" className="home-statement">
            THE ENGINE DECIDES. <span className="side-red">SAKI EXPLAINS.</span>
          </h2>
          <div className="home-principle-body">
            <p>
              Every suggestion comes from scoring code that runs the same way every time, using counter win rates
              from mlbbhub and pro picks from Liquipedia. The AI never picks heroes or invents stats. It only puts
              the engine’s numbers into words.
            </p>
            <div className="legend">
              <span className="chip-static"><i className="seg-counter" />COUNTER</span>
              <span className="chip-static"><i className="seg-lane" />LANE</span>
              <span className="chip-static"><i className="seg-meta" />META</span>
            </div>
          </div>
        </section>

        <section className="home-final cut" aria-labelledby="final-title">
          <h2 id="final-title" className="home-h2">YOUR NEXT DRAFT STARTS HERE.</h2>
          <p>Free, in your browser, nothing to install.</p>
          <Link to="/draft" className="btn btn-light cut-sm home-btn">START A DRAFT</Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}
