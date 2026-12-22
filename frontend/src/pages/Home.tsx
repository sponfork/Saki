import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getHeroes } from '../api'
import { Portrait } from '../components/Portrait'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { EXAMPLE, exampleScore, HERO_COUNT, PRO_GAMES, PRO_SOURCE } from '../home'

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
  const [names, setNames] = useState(new Map<string, string>())

  useEffect(() => {
    document.title = 'Saki · MLBB draft coach'
    getHeroes().then((h) => { setHeroCount(h.length); setNames(new Map(h.map((x) => [x.slug, x.name]))) }).catch(() => {})
  }, [])

  const { counter, lane, meta } = EXAMPLE.factors
  const score = exampleScore()
  const pickName = names.get(EXAMPLE.pick) ?? 'Chou'

  return (
    <div className="app page home">
      <SiteHeader>
        <Link to="/draft" className="btn btn-brand cut-sm home-nav-cta">Start a draft</Link>
      </SiteHeader>

      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-copy">
            <h1 id="home-title" className="home-title" tabIndex={-1}>Know your pick before the timer runs out.</h1>
            <p className="home-lede">
              Put the bans and picks in as they happen. Saki scores every hero still open for the side
              on the clock: how it does against the enemy picks in Mythic ranked, which lane your team
              still needs, and how often MPL teams draft it.
            </p>
            <div className="home-ctas">
              <Link to="/draft" className="btn btn-brand cut-sm home-btn">Start a draft</Link>
              <Link to="/heroes" className="home-link">Or look up a hero’s counters</Link>
            </div>
            <p className="home-note num">
              {heroCount} heroes · {PRO_GAMES} {PRO_SOURCE} games · Tournament and Ranked turn order · no account
            </p>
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

        <section className="home-score" aria-labelledby="score-title">
          <h2 id="score-title" className="home-h2">Where the +{score.toFixed(1)} comes from</h2>
          <dl className="home-factors">
            <div>
              <dt><i className="seg-counter" />Counter +{counter.toFixed(1)}</dt>
              <dd>In Mythic ranked, Chou’s win rate into X.Borg is 2.8 points above his usual. Joy gives him nothing. Counter data comes from mlbbhub.</dd>
            </div>
            <div>
              <dt><i className="seg-lane" />Lane +{lane.toFixed(1)}</dt>
              <dd>Blue has a roamer and a jungler, nobody in EXP. A hero that fills an empty lane gets a flat bonus.</dd>
            </div>
            <div>
              <dt><i className="seg-meta" />Meta +{meta.toFixed(1)}</dt>
              <dd>How often MPL teams pick or ban it. It counts for less in Ranked, where pro habits matter less.</dd>
            </div>
          </dl>
          <p className="home-principle">
            The numbers come from scoring code, the same way every time. Ask Saki and an AI puts them into
            words, but it never picks the hero or makes up a stat.
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}
