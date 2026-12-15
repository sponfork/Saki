import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError, explain, getFormats, getHeroes, suggest,
  type DraftFormat, type Hero, type SuggestOut,
} from './api'
import { FaceOff } from './components/FaceOff'
import { HeroGrid, type Taken } from './components/HeroGrid'
import { LaneBoard } from './components/LaneBoard'
import { MatchupPanel } from './components/MatchupPanel'
import { SakiCard, type Commentary } from './components/SakiCard'
import { Timeline } from './components/Timeline'
import { WhyPicks } from './components/WhyPicks'
import { SiteFooter } from './components/SiteFooter'
import { SiteHeader } from './components/SiteHeader'
import { banPhaseEnd, SKIP } from './draft'
import type { Lane } from './lanes'

const NO_COMMENTARY: Commentary = { text: null, loading: false, error: null }

export default function App() {
  const [heroes, setHeroes] = useState<Hero[]>([])
  const [formats, setFormats] = useState<DraftFormat[]>([])
  const [formatId, setFormatId] = useState('mpl')
  // The whole draft is this list: the hero chosen at each step, in order.
  const [choices, setChoices] = useState<string[]>([])
  const [result, setResult] = useState<SuggestOut | null>(null)
  const [lane, setLane] = useState<Lane | null>(null) // lane filter for suggestions (null = any)
  const [resultLane, setResultLane] = useState<Lane | null>(null) // the filter `result` was made with
  const [commentary, setCommentary] = useState<Commentary>(NO_COMMENTARY)
  const [error, setError] = useState<string | null>(null)
  const sakiOffline = useRef(false) // no API key on the server: stop offering
  const askCtrl = useRef<AbortController | null>(null)
  const [loadTry, setLoadTry] = useState(0) // bump to retry loading heroes/formats
  const [pendingFormat, setPendingFormat] = useState<string | null>(null) // asked to switch mid-draft

  useEffect(() => { document.title = 'Saki · MLBB draft coach' }, [])

  useEffect(() => {
    Promise.all([getHeroes(), getFormats()])
      .then(([h, f]) => { setHeroes(h); setFormats(f); setError(null) })
      .catch(() => setError("Saki can't load right now. Check your connection and try again."))
  }, [loadTry])

  // Every time the draft changes, ask the engine for suggestions (fast and free).
  // AbortController cancels the previous request if the user clicks again before it finishes.
  useEffect(() => {
    const ctrl = new AbortController()
    askCtrl.current?.abort()
    setCommentary(NO_COMMENTARY)
    suggest(formatId, choices, 5, lane, ctrl.signal)
      .then((r) => {
        setResult(r)
        setResultLane(lane)
        setError(null)
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        if (err instanceof ApiError && err.status === 422) {
          setError(err.message)
          setChoices((c) => c.slice(0, -1)) // undo the illegal move
        } else {
          setError("Saki can't reach the server. Check your connection and try again.")
        }
      })
    return () => ctrl.abort()
  }, [formatId, choices, lane])

  // Saki's LLM commentary is on demand: the free Groq tier allows only ~7 answers a minute
  // for the whole site, so we never call it automatically. The server caches answers too.
  const askSaki = () => {
    askCtrl.current?.abort()
    const ctrl = new AbortController()
    askCtrl.current = ctrl
    setCommentary({ text: null, loading: true, error: null })
    explain(formatId, choices, lane, ctrl.signal).then(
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

  // Waiting for the engine's answer to the latest move or lane filter (the old answer is for
  // another step, or another lane).
  const loading = !result || (!result.done && (result.step?.index !== choices.length || resultLane !== lane))
  // While loading, Saki's card and the why-rows keep showing the previous answer, dimmed and
  // not clickable, instead of flashing empty. Anything that acts uses only fresh data.
  const step = result?.step ?? null
  const shown = result?.suggestions ?? []
  const suggestions = loading ? [] : shown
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
  const switchFormat = (id: string) => { setFormatId(id); setChoices([]); setResult(null); setPendingFormat(null) }
  // Switching format clears the draft, so ask first if there's anything to lose.
  const requestFormat = (id: string) => {
    if (id === formatId) return
    if (choices.length) setPendingFormat(id)
    else switchFormat(id)
  }
  const undo = () => setChoices((c) => c.slice(0, -1))
  const newDraft = () => setChoices([])
  // The matchup panel appears once anyone has picked a hero (each pick adds win-rate evidence).
  const hasPicks = !!result && (result.matchup.blue.evidence.length > 0 || result.matchup.red.evidence.length > 0)
  const pendingName = formats.find((f) => f.id === pendingFormat)?.name

  return (
    <div className="app">
      <SiteHeader>
        <div className="formats" role="group" aria-label="Draft format">
          {[...formats.filter((f) => !f.test), ...formats.filter((f) => f.test)].map((f) => (
            <button key={f.id} type="button" aria-pressed={f.id === formatId}
              className={`chip cut-sm ${f.test ? 'chip-test' : ''} ${f.id === formatId ? 'chip-on' : ''}`}
              onClick={() => requestFormat(f.id)} title={f.test ? `Test mode. ${f.description}` : f.description}>
              {f.short}{f.test && <span className="chip-tag">TEST</span>}
            </button>
          ))}
        </div>
        <div className="top-actions">
          <button type="button" className="btn btn-ghost cut-sm" onClick={() => choose(SKIP)} disabled={!banning} title="Leave this ban empty">SKIP BAN</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={skipBans} disabled={!banning} title="Leave the rest of this ban phase empty and go to picks">SKIP TO PICKS</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={undo} disabled={!choices.length}>UNDO</button>
          <button type="button" className="btn btn-ghost cut-sm" onClick={newDraft} disabled={!choices.length}>NEW DRAFT</button>
        </div>
      </SiteHeader>

      {pendingFormat && (
        <div className="alert alert-confirm" role="alertdialog" aria-label="Switch format?">
          <span>Switch to {pendingName}? This clears the current draft.</span>
          <span className="alert-actions">
            <button type="button" className="btn btn-ghost cut-sm" onClick={() => switchFormat(pendingFormat)} autoFocus>SWITCH</button>
            <button type="button" className="btn btn-ghost cut-sm" onClick={() => setPendingFormat(null)}>KEEP DRAFT</button>
          </span>
        </div>
      )}

      {error && (
        <div className="alert" role="alert">
          <span>{error}</span>
          {!format && <button type="button" className="btn btn-ghost cut-sm" onClick={() => setLoadTry((n) => n + 1)}>RETRY</button>}
        </div>
      )}

      <main className="board">
        <h1 className="sr-only" tabIndex={-1}>Draft board</h1>
      {format && (
        <>
          <Timeline format={format} index={choices.length} />
          <FaceOff format={format} choices={choices} step={step} heroes={heroMap} />
          <section className="panels">
            <SakiCard
              format={format} step={step} top={shown[0]} nameOf={nameOf} commentary={commentary}
              done={!!result?.done} loading={loading}
              onLock={() => top && !loading && choose(top.slug)}
              onAsk={askSaki}
              canAsk={!sakiOffline.current}
            />
            <WhyPicks step={step} suggestions={shown} nameOf={nameOf} onPick={choose} stale={loading} lane={lane} onLane={setLane} />
            <LaneBoard format={format} choices={choices} step={step} top={top} heroes={heroMap} />
          </section>
          {result && hasPicks && <MatchupPanel matchup={result.matchup} nameOf={nameOf} stale={loading} />}
          <HeroGrid heroes={heroes} taken={taken} ranks={ranks} threat={threat} disabled={!!result?.done} onPick={choose} />
        </>
      )}
      </main>

      {/* Phone bottom bar: always there once the board loads, so it never jumps or vanishes. */}
      {format && (
        <div className="mobile-bar">
          <button type="button" className="btn btn-ghost cut-sm" onClick={undo} disabled={!choices.length}>UNDO</button>
          {banning && <button type="button" className="btn btn-ghost cut-sm" onClick={skipBans} title="Leave the rest of this ban phase empty and go to picks">SKIP</button>}
          {result?.done ? (
            <button type="button" className="btn btn-primary cut-sm bg-blue" onClick={newDraft}>NEW DRAFT</button>
          ) : (
            <button type="button" className={`btn btn-primary cut-sm bg-${step?.side ?? 'blue'}`} onClick={() => top && choose(top.slug)} disabled={loading || !top || !step}>
              {loading || !top || !step ? 'THINKING…' : `${step.action === 'pick' ? 'LOCK IN' : 'BAN'} ${top.name.toUpperCase()}`}
            </button>
          )}
        </div>
      )}

      <SiteFooter />
    </div>
  )
}
