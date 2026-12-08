import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError, explain, getFormats, getHeroes, suggest,
  type DraftFormat, type Hero, type SuggestOut,
} from './api'
import { FaceOff } from './components/FaceOff'
import { HeroGrid, type Taken } from './components/HeroGrid'
import { LaneBoard } from './components/LaneBoard'
import { SakiCard, type Commentary } from './components/SakiCard'
import { Timeline } from './components/Timeline'
import { WhyPicks } from './components/WhyPicks'
import { banPhaseEnd, SKIP } from './draft'

const NO_COMMENTARY: Commentary = { text: null, loading: false, error: null }

export default function App() {
  const [heroes, setHeroes] = useState<Hero[]>([])
  const [formats, setFormats] = useState<DraftFormat[]>([])
  const [formatId, setFormatId] = useState('mpl')
  // The whole draft is this list: the hero chosen at each step, in order.
  const [choices, setChoices] = useState<string[]>([])
  const [result, setResult] = useState<SuggestOut | null>(null)
  const [commentary, setCommentary] = useState<Commentary>(NO_COMMENTARY)
  const [error, setError] = useState<string | null>(null)
  const sakiOffline = useRef(false) // no API key on the server: stop offering
  const askCtrl = useRef<AbortController | null>(null)

  useEffect(() => {
    Promise.all([getHeroes(), getFormats()])
      .then(([h, f]) => { setHeroes(h); setFormats(f) })
      .catch(() => setError("Can't reach the Saki API. Is the backend running?"))
  }, [])

  // Every time the draft changes, ask the engine for suggestions (fast and free).
  // AbortController cancels the previous request if the user clicks again before it finishes.
  useEffect(() => {
    const ctrl = new AbortController()
    askCtrl.current?.abort()
    setCommentary(NO_COMMENTARY)
    suggest(formatId, choices, 5, ctrl.signal)
      .then((r) => {
        setResult(r)
        setError(null)
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        if (err instanceof ApiError && err.status === 422) {
          setError(err.message)
          setChoices((c) => c.slice(0, -1)) // undo the illegal move
        } else {
          setError("Can't reach the Saki API.")
        }
      })
    return () => ctrl.abort()
  }, [formatId, choices])

  // Saki's LLM commentary is on demand: the free Groq tier allows only ~7 answers a minute
  // for the whole site, so we never call it automatically. The server caches answers too.
  const askSaki = () => {
    askCtrl.current?.abort()
    const ctrl = new AbortController()
    askCtrl.current = ctrl
    setCommentary({ text: null, loading: true, error: null })
    explain(formatId, choices, ctrl.signal).then(
      (e) => setCommentary({ text: e.explanation, loading: false, error: null }),
      (err) => {
        if (ctrl.signal.aborted) return
        if (err instanceof ApiError && err.status === 503) sakiOffline.current = true
        setCommentary({ text: null, loading: false, error: err instanceof ApiError ? err.message : 'Saki is unavailable right now.' })
      },
    )
  }

  const format = formats.find((f) => f.id === formatId)
  const heroMap = useMemo(() => new Map(heroes.map((h) => [h.slug, h])), [heroes])
  const nameOf = useCallback((slug: string) => heroMap.get(slug)?.name ?? slug, [heroMap])

  const step = result?.step ?? null
  const suggestions = result && result.step?.index === choices.length ? result.suggestions : []
  const top = suggestions[0]

  const taken = useMemo(() => {
    const m = new Map<string, Taken>()
    format?.steps.slice(0, choices.length).forEach((s, i) => { if (choices[i] !== SKIP) m.set(choices[i], { side: s.side, action: s.action }) })
    return m
  }, [format, choices])
  const ranks = useMemo(() => new Map(suggestions.slice(0, 4).map((s, i) => [s.slug, i + 1])), [suggestions])
  const threat = top?.evidence.find((e) => e.type === 'open_counter')?.hero ?? null

  const choose = (slug: string) => { if (!result?.done) setChoices((c) => [...c, slug]) }
  // Bans are optional: fill the rest of this ban phase with SKIP and go straight to picking.
  const skipBans = () => {
    if (!format || step?.action !== 'ban') return
    setChoices((c) => [...c, ...Array(banPhaseEnd(format, c.length) - c.length).fill(SKIP)])
  }
  const banning = step?.action === 'ban' && step.index === choices.length
  const switchFormat = (id: string) => { setFormatId(id); setChoices([]); setResult(null) }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="wordmark">SAKI<span className="side-blue">//</span><span className="side-red">DRAFT</span></span>
          <span className="muted small tagline">Your MLBB draft coach</span>
        </div>
        <div className="formats" role="group" aria-label="Draft format">
          {formats.map((f) => (
            <button key={f.id} type="button" aria-pressed={f.id === formatId} className={`chip cut-sm ${f.id === formatId ? 'chip-on' : ''}`} onClick={() => switchFormat(f.id)} title={f.description}>
              {f.id === 'mpl' ? 'TOURNAMENT' : f.id.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="top-actions">
          <button type="button" className="btn btn-ghost cut-sm" onClick={() => choose(SKIP)} disabled={!banning} title="Leave this ban empty">SKIP BAN</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={skipBans} disabled={!banning} title="Leave the rest of this ban phase empty and go to picks">SKIP TO PICKS</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={() => setChoices((c) => c.slice(0, -1))} disabled={!choices.length}>UNDO</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={() => setChoices([])} disabled={!choices.length}>NEW DRAFT</button>
        </div>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      {format && (
        <>
          <Timeline format={format} index={choices.length} />
          <FaceOff format={format} choices={choices} step={step} heroes={heroMap} />
          <section className="panels">
            <SakiCard
              format={format} step={step} top={top} nameOf={nameOf} commentary={commentary}
              onLock={() => top && choose(top.slug)}
              onAsk={askSaki}
              canAsk={!sakiOffline.current}
            />
            <WhyPicks step={step} suggestions={suggestions} nameOf={nameOf} onPick={choose} />
            <LaneBoard format={format} choices={choices} step={step} top={top} heroes={heroMap} />
          </section>
          <HeroGrid heroes={heroes} taken={taken} ranks={ranks} threat={threat} disabled={!!result?.done} onPick={choose} />
        </>
      )}

      {top && step && (
        <div className="mobile-bar">
          <button type="button" className="btn btn-ghost cut-sm" onClick={() => setChoices((c) => c.slice(0, -1))} disabled={!choices.length}>UNDO</button>
          <button type="button" className={`btn btn-primary cut-sm bg-${step.side}`} onClick={() => choose(top.slug)}>
            {step.action === 'pick' ? 'LOCK IN' : 'BAN'} {top.name.toUpperCase()}
          </button>
        </div>
      )}

      <footer className="footer small muted">
        <span>
          Counter data: <a href="https://mlbbhub.com">mlbbhub.com</a> (ranked) · Pro data:{' '}
          <a href="https://liquipedia.net/mobilelegends">Liquipedia</a> (CC-BY-SA 3.0)
        </span>
        <span>Fan project. Not affiliated with Moonton. Mobile Legends: Bang Bang is a trademark of Moonton.</span>
      </footer>
    </div>
  )
}
