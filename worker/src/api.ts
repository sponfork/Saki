/**
 * The /api routes (port of backend/api/routes.py). Thin layer: validate input,
 * call the engine, shape the output. Kept separate from index.ts so tests can call
 * it with fake data and a fake explainer.
 */
import { type GameData } from './engine/data'
import { apply, currentStep, DraftError, isDone, newDraft, type DraftState } from './engine/draft'
import { FORMATS } from './engine/formats'
import { heroProfile } from './engine/profile'
import { matchup } from './engine/matchup'
import { LANES, suggest, type Suggestion } from './engine/scoring'
import { buildMessages, explain, LLMBusy, type Explainer } from './llm/saki'

export interface Deps {
  data: GameData // heroes + MPL games (hero pages and Ranked)
  proLanesData: GameData // the same, with heroes only in the lanes pros play (formats with pro_data "mpl_pro_lanes")
  seasonData: GameData // heroes + tournament games since the last season reset (formats with pro_data "season")
  explainer: Explainer | null // null when GROQ_API_KEY isn't set
  model: string
  cache: Map<string, string> // draft position -> Saki's answer (saves the small free LLM quota)
}

const CACHE_SIZE = 512

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (status: number, detail: string) => json({ detail }, status)

class HttpError extends Error {
  constructor(public status: number, detail: string) { super(detail) }
}

const MAX_BODY_BYTES = 16 * 1024 // a full draft is well under 1 KB

/** Same rules as DraftIn in backend/api/schemas.py. */
function parseDraftIn(body: unknown): { format: string; choices: string[]; n: number; lane: string | null } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(422, 'body must be a JSON object')
  const b = body as Record<string, unknown>
  // A missing field gets its default; a field sent as null is an error (as in FastAPI).
  const format = 'format' in b ? b.format : 'mpl'
  const choices = 'choices' in b ? b.choices : []
  const n = 'n' in b ? b.n : 5
  const lane = 'lane' in b ? b.lane : null // null is allowed here: it means any lane
  if (typeof format !== 'string') throw new HttpError(422, 'format must be a string')
  if (!Array.isArray(choices) || choices.some((c) => typeof c !== 'string')) throw new HttpError(422, 'choices must be a list of strings')
  if (choices.length > 40) throw new HttpError(422, 'choices can have at most 40 items')
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 20) throw new HttpError(422, 'n must be a whole number from 1 to 20')
  if (lane !== null && !(typeof lane === 'string' && (LANES as readonly string[]).includes(lane))) {
    throw new HttpError(422, `lane must be one of ${LANES.join(', ')} (or null)`)
  }
  return { format, choices: choices as string[], n, lane: lane as string | null }
}

/** The data a format learns from. An unknown format is rejected later, in replay. */
const draftData = (deps: Deps, format: string): GameData => {
  const source = Object.hasOwn(FORMATS, format) ? FORMATS[format].pro_data : 'mpl'
  if (source === 'season') return deps.seasonData
  return source === 'mpl_pro_lanes' ? deps.proLanesData : deps.data
}

/** Rebuild the draft from the list of choices, checking every move is legal. */
function replay(format: string, choices: string[], data: GameData): DraftState {
  try {
    let state = newDraft(format)
    for (const hero of choices) state = apply(state, hero, data)
    return state
  } catch (e) {
    if (e instanceof DraftError) throw new HttpError(422, e.message)
    throw e
  }
}

function suggestOut(state: DraftState, data: GameData, suggestions: Suggestion[]) {
  const step = currentStep(state)
  return {
    format: state.formatId,
    done: isDone(state),
    step: step ? { index: state.choices.length, side: step.side, action: step.action, simultaneous: step.simultaneous } : null,
    suggestions: suggestions.map((s) => ({
      slug: s.slug, name: data.heroes.get(s.slug)!.name, score: s.score, factors: s.factors, evidence: s.evidence,
    })),
    matchup: matchup(state, data),
  }
}

/**
 * Only real JSON requests. Requiring Content-Type: application/json also means other
 * websites can't make a visitor's browser POST here without a CORS check (a text/plain
 * POST would skip it) and spend Saki's small LLM quota.
 */
async function readJson(request: Request): Promise<unknown> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'send the body as JSON (Content-Type: application/json)')
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large')
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large')
  try { return JSON.parse(text) } catch { throw new HttpError(422, 'body must be JSON') }
}

// Which methods each route accepts (anything else on a known path is 405, like FastAPI).
const ROUTES: [RegExp, string][] = [
  [/^\/health$/, 'GET'], [/^\/heroes$/, 'GET'], [/^\/heroes\/[^/]+$/, 'GET'], [/^\/formats$/, 'GET'],
  [/^\/draft\/suggest$/, 'POST'], [/^\/draft\/explain$/, 'POST'],
]

/** HEAD = GET without the body (uptime checkers use it). */
export async function handleApi(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'HEAD') return route(request, deps)
  const res = await route(new Request(request.url, { method: 'GET', headers: request.headers }), deps)
  return new Response(null, { status: res.status, headers: res.headers })
}

async function route(request: Request, deps: Deps): Promise<Response> {
  const { data } = deps
  // "/api/heroes/" and "/api/heroes" are the same route.
  const path = new URL(request.url).pathname.replace(/^\/api/, '').replace(/\/+$/, '')
  const method = request.method
  try {
    if (method === 'GET' && path === '/health') return json({ ok: true, llm_configured: deps.explainer !== null })

    if (method === 'GET' && path === '/heroes') {
      const list = [...data.heroes.values()]
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((h) => ({ slug: h.slug, name: h.name, roles: h.roles, lanes: h.lanes, win_rate: h.win_rate, peak_phase: h.peak_phase, weak_phase: h.weak_phase, tags: h.tags, tags_checked: h.tags_checked }))
      return json(list)
    }

    const heroMatch = path.match(/^\/heroes\/([^/]+)$/)
    if (method === 'GET' && heroMatch) {
      let slug: string
      try { slug = decodeURIComponent(heroMatch[1]) } catch { return fail(404, 'unknown hero') }
      if (!data.heroes.has(slug)) return fail(404, `unknown hero '${slug}'`)
      return json(heroProfile(slug, data))
    }

    if (method === 'GET' && path === '/formats') {
      return json(Object.values(FORMATS).map((f) => ({
        id: f.id, name: f.name, short: f.short, test: f.test, description: f.description,
        steps: f.steps.map((s, index) => ({ index, side: s.side, action: s.action, simultaneous: s.simultaneous })),
        lanes: Object.fromEntries([...draftData(deps, f.id).heroes.values()].filter((h) => h.lanes.length !== h.all_lanes.length).map((h) => [h.slug, h.lanes])),
        win_rates: Object.fromEntries([...draftData(deps, f.id).heroes.values()].filter((h) => h.win_rate !== data.heroes.get(h.slug)!.win_rate).map((h) => [h.slug, h.win_rate])),
        counters: draftData(deps, f.id).beats.size > 0,
      })))
    }

    if (method === 'POST' && path === '/draft/suggest') {
      const body = parseDraftIn(await readJson(request))
      const data = draftData(deps, body.format)
      const state = replay(body.format, body.choices, data)
      return json(suggestOut(state, data, suggest(state, data, body.n, body.lane)))
    }

    if (method === 'POST' && path === '/draft/explain') {
      if (!deps.explainer) return fail(503, "Saki's commentary is off: GROQ_API_KEY is not set.")
      const body = parseDraftIn(await readJson(request))
      const data = draftData(deps, body.format)
      const state = replay(body.format, body.choices, data)
      if (isDone(state)) return fail(422, 'draft is complete; nothing to explain')
      // Suggestions come from the engine (never from the request). Scored once: CPU time is
      // limited on Cloudflare's free plan. Saki talks about the top few only.
      const suggestions = suggest(state, data, Math.min(body.n, 5), body.lane)
      const out = suggestOut(state, data, suggestions)
      const messages = buildMessages(state, suggestions, data, body.lane)
      const key = JSON.stringify([state.formatId, state.choices, body.lane]) // each lane filter gets its own answer
      let text = deps.cache.get(key)
      if (text === undefined) {
        try {
          text = await explain(deps.explainer, messages)
        } catch (e) {
          if (e instanceof LLMBusy) return fail(429, 'Saki is busy right now (free API limit). Try again in a few seconds.')
          console.error('LLM call failed', e)
          return fail(502, "Saki couldn't reach the language model; try again.")
        }
        deps.cache.set(key, text)
        if (deps.cache.size > CACHE_SIZE) deps.cache.delete(deps.cache.keys().next().value!) // drop the oldest
      } else {
        deps.cache.delete(key) // move to the end: most recently used
        deps.cache.set(key, text)
      }
      return json({ ...out, explanation: text, model: deps.model })
    }

    if (ROUTES.some(([re]) => re.test(path))) return fail(405, 'Method Not Allowed')
    return fail(404, 'Not Found')
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message)
    throw e
  }
}
