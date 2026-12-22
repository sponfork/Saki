import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getHeroes, suggest, type Suggestion } from '../api'
import { Portrait } from '../components/Portrait'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { evidenceLine, explainFactor, FACTOR_CLASS, factorRows, splitFactors, type NameOf } from '../evidence'
import { EXAMPLE, EXAMPLE_CHOICES, EXAMPLE_NAMES, EXAMPLE_PICKS, HERO_COUNT, PRO_GAMES, PRO_SOURCE } from '../home'

/** A side of the example draft: two picked heroes, then empty slots. `trying` is the visitor's choice. */
function ExampleSide({ side, heroes, trying, nameOf }: { side: 'blue' | 'red'; heroes: string[]; trying?: string; nameOf: NameOf }) {
  return (
    <div className="ex-side">
      <span className={`ex-side-label side-${side}`}>{side.toUpperCase()} SIDE</span>
      <div className="ex-slots">
        {[0, 1, 2, 3, 4].map((i) => {
          const isTry = !!trying && i === heroes.length
          const slug = isTry ? trying : heroes[i]
          const name = slug ? nameOf(slug) : undefined
          return (
            <div key={i} className={`ex-slot ${isTry ? 'ex-slot-try' : slug ? `ex-slot-${side}` : ''}`}>
              {slug && <Portrait key={slug} slug={slug} name={name} className="ex-portrait" />}
              {name && <span className="sr-only">{name}{isTry ? ' (your choice)' : ''}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const total = (parts: [string, number][]) => parts.reduce((t, [, v]) => t + v, 0)

/** Risks left of zero, gains right, like the draft board. All three picks share one scale. */
function ExampleBar({ pick, picks }: { pick: Suggestion; picks: Suggestion[] }) {
  const split = picks.map(splitFactors)
  const maxRisk = Math.max(...split.map((s) => total(s.risks)))
  const span = maxRisk + Math.max(...split.map((s) => total(s.gains)))
  const { gains, risks } = splitFactors(pick)
  const width = (v: number) => ({ width: `${(100 * v) / span}%` })
  return (
    <div className="ex-bar" aria-hidden="true" key={pick.slug}>
      <span style={width(maxRisk - total(risks))} />
      {risks.map(([k, v]) => <span key={k} className="ex-seg ex-seg-neg seg-risk" style={width(v)} />)}
      <span className="ex-zero" />
      {gains.map(([k, v]) => <span key={k} className={`ex-seg ${FACTOR_CLASS[k] ?? 'seg-meta'}`} style={width(v)} />)}
    </div>
  )
}

/** /: what Saki is, an example draft to try, and the way into the draft board. */
export function Home() {
  // Counts and the example start from committed data (checked in home.test.ts) and update from the API.
  const [heroCount, setHeroCount] = useState(HERO_COUNT)
  const [names, setNames] = useState(new Map(Object.entries(EXAMPLE_NAMES)))
  const [picks, setPicks] = useState(EXAMPLE_PICKS)
  const [selected, setSelected] = useState(0)

  useEffect(() => {
    document.title = 'Saki · MLBB draft coach'
    getHeroes().then((h) => { setHeroCount(h.length); setNames(new Map(h.map((x) => [x.slug, x.name]))) }).catch(() => {})
    const ctrl = new AbortController()
    suggest(EXAMPLE.format, EXAMPLE_CHOICES, 3, null, ctrl.signal)
      .then((r) => { if (r.suggestions.length === 3) setPicks(r.suggestions) })
      .catch(() => {}) // the committed picks stay
    return () => ctrl.abort()
  }, [])

  const nameOf = (slug: string) => names.get(slug) ?? slug
  const pick = picks[selected]
  const rows = factorRows(pick)
  const note = pick.evidence.map((e) => evidenceLine(e, nameOf)).filter(Boolean).join(' · ')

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

          <figure className="ex-card cut" aria-label="Example draft: choose a pick for blue">
            <div className="ex-head">
              <span className="eyebrow">EXAMPLE DRAFT · BANS SKIPPED</span>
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
              <ExampleSide side="blue" heroes={EXAMPLE.blue} trying={pick.slug} nameOf={nameOf} />
              <span className="ex-vs" aria-hidden="true">VS</span>
              <ExampleSide side="red" heroes={EXAMPLE.red} nameOf={nameOf} />
            </div>
            <div className="ex-suggest">
              <p className="ex-prompt" id="ex-prompt">You’re blue. Who do you lock in?</p>
              <div className="ex-options" role="group" aria-labelledby="ex-prompt">
                {picks.map((p, i) => (
                  <button key={p.slug} type="button" className="ex-option cut-sm" aria-pressed={i === selected} onClick={() => setSelected(i)}>
                    <Portrait slug={p.slug} name={p.name} className="ex-option-img cut-sm" />
                    <span className="ex-option-name">{p.name}</span>
                    <span className="ex-option-score num">{p.score.toFixed(2)}</span>
                  </button>
                ))}
              </div>
              <ExampleBar pick={pick} picks={picks} />
              <div className="legend small num">
                {rows.map((f) => <span key={f.key}><i className={f.className} />{f.label.toUpperCase()} {f.value}</span>)}
              </div>
              <p className="ex-note">{note}</p>
              <Link to="/draft" state={{ choices: [...EXAMPLE_CHOICES, pick.slug] }} className="btn btn-brand cut-sm home-btn">
                Continue with {pick.name}
              </Link>
            </div>
          </figure>
        </section>

        <section className="home-score" aria-labelledby="score-title">
          <h2 id="score-title" className="home-h2" aria-live="polite">Where {pick.name}’s {pick.score.toFixed(2)} comes from</h2>
          <dl className="home-factors">
            {rows.map((f) => (
              <div key={f.key}>
                <dt><i className={f.className} />{f.label} {f.value}</dt>
                <dd>{explainFactor(pick, f.key, nameOf)}</dd>
              </div>
            ))}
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
