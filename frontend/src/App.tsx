import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  ApiError, explain, getFormats, getHero, getHeroes, suggest,
  type DraftFormat, type Hero, type HeroProfile, type SuggestOut,
} from './api'
import { FaceOff } from './components/FaceOff'
import { HeroDock } from './components/HeroDock'
import { HeroGrid, type Taken } from './components/HeroGrid'
import { LaneBoard } from './components/LaneBoard'
import { MatchupPanel } from './components/MatchupPanel'
import { SakiCard, type Commentary } from './components/SakiCard'
import { Timeline } from './components/Timeline'
import { WhyPicks } from './components/WhyPicks'
import { SiteFooter } from './components/SiteFooter'
import { SiteHeader } from './components/SiteHeader'
import { banPhaseEnd, heroesFor, SKIP } from './draft'
import type { Lane } from './lanes'
import { edgeChips, profileEvidence } from './preview'

const NO_COMMENTARY: Commentary = { text: null, loading: false, error: null }
const TOP = 20 // the API's maximum: the rows show 3, the dock can explain all 20

/** The homepage's example hands over its draft as router state: { choices: [...] }. */
function handedOver(state: unknown): string[] {
  const c = (state as { choices?: unknown } | null)?.choices
  return Array.isArray(c) && c.every((x) => typeof x === 'string') ? c : []
}

export default function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const [heroes, setHeroes] = useState<Hero[]>([])
  const [formats, setFormats] = useState<DraftFormat[]>([])
  const [formatId, setFormatId] = useState('mpl')
  // The whole draft is this list: the hero chosen at each step, in order.
  const [choices, setChoices] = useState<string[]>(() => handedOver(location.state))
  const [result, setResult] = useState<SuggestOut | null>(null)
  const [lane, setLane] = useState<Lane | null>(null) // lane filter for suggestions (null = any)
  const [resultLane, setResultLane] = useState<Lane | null>(null) // the filter `result` was made with
  const [commentary, setCommentary] = useState<Commentary>(NO_COMMENTARY)
  const [error, setError] = useState<string | null>(null)
  const sakiOffline = useRef(false) // no API key on the server: stop offering
  const askCtrl = useRef<AbortController | null>(null)
  const [loadTry, setLoadTry] = useState(0) // bump to retry loading heroes/formats
  const [pendingFormat, setPendingFormat] = useState<string | null>(null) // asked to switch mid-draft
  const [preview, setPreview] = useState<{ slug: string; held: boolean } | null>(null) // hero under the mouse, focus or a long press
  const [nextSlug, setNextSlug] = useState<string | null>(null) // the hero Enter would choose in the search box
  const [profiles, setProfiles] = useState(new Map<string, HeroProfile>()) // hero pages fetched for previews
  const [announcement, setAnnouncement] = useState('') // read out by screen readers after each move

  useEffect(() => { document.title = 'Saki · MLBB draft coach' }, [])

  // Forget the handed-over draft once it's loaded, or a page refresh would bring it back.
  useEffect(() => { if (location.state) navigate(location.pathname, { replace: true, state: null }) }, [location, navigate])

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
    suggest(formatId, choices, TOP, lane, ctrl.signal)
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
  // A format can bring its own win rates (5-stack: current season only).
  const heroMap = useMemo(() => new Map(heroes.map((h) => [h.slug, { ...h, win_rate: format?.win_rates?.[h.slug] ?? h.win_rate }])), [heroes, format])
  const nameOf = useCallback((slug: string) => heroMap.get(slug)?.name ?? slug, [heroMap])

  // Waiting for the engine's answer to the latest move or lane filter (the old answer is for
  // another step, or another lane).
  const loading = !result || (!result.done && (result.step?.index !== choices.length || resultLane !== lane))
  // While loading, Saki's card and the why-rows keep showing the previous answer, dimmed and
  // not clickable, instead of flashing empty. Anything that acts uses only fresh data.
  const step = result?.step ?? null
  const shown = result?.suggestions ?? []
  const suggestions = useMemo(() => (loading ? [] : result?.suggestions ?? []), [loading, result])
  const top = suggestions[0]

  const taken = useMemo(() => {
    const m = new Map<string, Taken>()
    format?.steps.slice(0, choices.length).forEach((s, i) => { if (choices[i] !== SKIP) m.set(choices[i], { side: s.side, action: s.action }) })
    return m
  }, [format, choices])
  const ranks = useMemo(() => new Map(suggestions.slice(0, 4).map((s, i) => [s.slug, i + 1])), [suggestions])
  const threat = top?.evidence.find((e) => e.type === 'open_counter')?.hero ?? null

  const turn = format?.steps[choices.length] ?? null // whose move it is, known without waiting for the engine
  const choose = useCallback((slug: string) => {
    if (!format || !turn) return
    // Checked again inside the update, so two very fast inputs can't draft a hero twice.
    setChoices((c) => (c.length >= format.steps.length || (slug !== SKIP && c.includes(slug)) ? c : [...c, slug]))
    setPreview(null)
    setAnnouncement(slug === SKIP ? `${turn.side} ban skipped` : turn.action === 'pick' ? `${nameOf(slug)} picked for ${turn.side}` : `${nameOf(slug)} banned by ${turn.side}`)
  }, [format, turn, nameOf])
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
  const undo = useCallback(() => { setChoices((c) => c.slice(0, -1)); setPreview(null); setAnnouncement('Last step undone') }, [])
  // Ctrl/Cmd+Z undoes a step, unless you're in a text box with text (then it undoes typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return
      if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox' && e.target.value) return
      e.preventDefault()
      if (choices.length) undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, choices.length])
  const newDraft = () => { setChoices([]); setPreview(null) }
  // The matchup panel appears once anyone has picked a hero (each pick adds win-rate evidence).
  const hasPicks = !!result && (result.matchup.blue.evidence.length > 0 || result.matchup.red.evidence.length > 0)

  // ---- hero preview: one hero drives the dock, the lane hint and the chips on the portraits ----
  const onPreview = useCallback((slug: string | null, held = false) => setPreview(slug ? { slug, held } : null), [])
  // Hover, focus or a long press wins; otherwise describe the hero that Enter would choose.
  const wanted = preview?.slug ?? nextSlug
  const onNext = useCallback((slug: string | null) => { setNextSlug(slug); if (slug) setPreview(null) }, [])
  const previewSlug = wanted && !taken.has(wanted) ? wanted : null
  const dockSlug = previewSlug ?? shown[0]?.slug
  const dockHero = dockSlug ? heroMap.get(dockSlug) : undefined
  // While loading, `shown` is the previous position: fine (dimmed) for the resting dock, but a
  // previewed hero must not show an old score as if it were current.
  const ranked = previewSlug ? suggestions : shown
  const dockIndex = ranked.findIndex((s) => s.slug === dockSlug)
  const dockSuggestion = ranked[dockIndex]
  // Outside the top 20, look the hero's counters up on its own page (once per hero).
  const needsProfile = previewSlug && format?.counters !== false && !loading && !dockSuggestion && !profiles.has(previewSlug) ? previewSlug : null
  useEffect(() => {
    if (!needsProfile) return
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      getHero(needsProfile, ctrl.signal).then(
        (p) => setProfiles((m) => new Map(m).set(p.slug, p)),
        () => {}, // the dock just shows no matchups; it never claims there are none
      )
    }, 120)
    return () => { window.clearTimeout(t); ctrl.abort() }
  }, [needsProfile])
  const previewEvidence = useMemo(() => {
    if (!previewSlug || !format || !turn) return []
    const s = suggestions.find((x) => x.slug === previewSlug)
    if (s) return s.evidence
    if (format.counters === false) return []
    const p = profiles.get(previewSlug)
    const picks = (side: 'blue' | 'red') => heroesFor(format, choices, side, 'pick')
    return p ? profileEvidence(p, turn.action, picks(turn.side), picks(turn.side === 'blue' ? 'red' : 'blue')) : []
  }, [previewSlug, suggestions, profiles, format, choices, turn])
  const chips = useMemo(() => edgeChips(previewEvidence, previewSlug ? nameOf(previewSlug) : '', nameOf), [previewEvidence, previewSlug, nameOf])
  const showDock = !!dockHero && !!turn && !result?.done

  const pendingName = formats.find((f) => f.id === pendingFormat)?.name

  return (
    <div className={`app ${showDock ? 'has-dock' : ''}`}>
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
        <p className="sr-only" aria-live="polite">{announcement}</p>
      {format && (
        <>
          <Timeline format={format} index={choices.length} />
          <FaceOff format={format} choices={choices} step={step} heroes={heroMap} chips={chips} />
          <section className="panels">
            <SakiCard
              format={format} step={step} top={shown[0]} nameOf={nameOf} commentary={commentary}
              done={!!result?.done} loading={loading}
              onLock={() => top && !loading && choose(top.slug)}
              onAsk={askSaki}
              canAsk={!sakiOffline.current}
            />
            <WhyPicks step={step} suggestions={shown} nameOf={nameOf} onPick={choose} onPreview={onPreview} stale={loading} lane={lane} onLane={setLane} />
            <LaneBoard format={format} choices={choices} step={turn} hintSlug={previewSlug ?? top?.slug} heroes={heroMap} />
          </section>
          {result && hasPicks && <MatchupPanel matchup={result.matchup} nameOf={nameOf} stale={loading} />}
          <HeroGrid heroes={heroes} taken={taken} ranks={ranks} threat={threat} disabled={!turn} action={turn?.action ?? 'pick'} onPick={choose} onPreview={onPreview} onNext={onNext} />
        </>
      )}
      </main>

      {showDock && (
        <HeroDock
          hero={dockHero} action={turn.action} suggestion={dockSuggestion} rank={dockIndex + 1}
          evidence={previewEvidence} topCount={TOP} lane={lane} loading={loading}
          held={!!previewSlug && !!preview?.held} nameOf={nameOf} onClose={() => setPreview(null)}
        />
      )}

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
