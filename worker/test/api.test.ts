// API tests. The LLM is a fake, so these never call Groq.
import { describe, expect, it } from 'vitest'
import heroesJson from '../../data/heroes.json'
import proJson from '../../data/pro_matches.json'
import tagsJson from '../../data/hero_tags.json'
import { handleApi, type Deps } from '../src/api'
import seasonJson from '../../data/season_matches.json'
import seasonRates from '../../data/season_win_rates.json'
import { buildGameData } from '../src/engine/data'
import type { Explainer, Message } from '../src/llm/saki'
import { LLMBusy } from '../src/llm/saki'

const data = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never, undefined, false)
const proLanesData = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never)
const seasonData = buildGameData(heroesJson as never, seasonJson as never, tagsJson as never, [seasonJson] as never, seasonRates)

class Fake implements Explainer {
  calls: Message[][] = []
  constructor(private replies: string[] = ["Ban Masha, we can't let her through."]) {}
  async complete(messages: Message[]) {
    this.calls.push(messages)
    return this.replies[Math.min(this.calls.length - 1, this.replies.length - 1)]
  }
}

const deps = (explainer: Explainer | null = null): Deps => ({ data, proLanesData, seasonData, explainer, model: 'test-model', cache: new Map() })
const get = (path: string, d = deps()) => handleApi(new Request(`http://x/api${path}`), d)
const post = (path: string, body: unknown, d = deps()) =>
  handleApi(new Request(`http://x/api${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), d)

describe('api', () => {
  it('health, heroes, formats', async () => {
    expect(await (await get('/health')).json()).toEqual({ ok: true, llm_configured: false })
    const heroes = (await (await get('/heroes')).json()) as { name: string }[]
    expect(heroes.length).toBe(134)
    expect(heroes.map((h) => h.name)).toEqual([...heroes.map((h) => h.name)].sort((a, b) => (a < b ? -1 : 1)))
    const formats = (await (await get('/formats')).json()) as { id: string; short: string; test: boolean }[]
    expect(formats.map((f) => f.id)).toEqual(['mpl', 'ranked', 'ranked_stack'])
    expect(formats.map((f) => f.short)).toEqual(['TOURNAMENT', 'RANKED', '5-STACK'])
    expect(formats.filter((f) => f.test).map((f) => f.id)).toEqual(['ranked_stack'])
  })

  it('hero profile and 404', async () => {
    const body = (await (await get('/heroes/aamon')).json()) as { name: string }
    expect(body.name).toBe('Aamon')
    expect((await get('/heroes/not-a-hero')).status).toBe(404)
    expect((await get('/nope')).status).toBe(404)
  })

  it('suggest validates the draft', async () => {
    const ok = (await (await post('/draft/suggest', { format: 'mpl', choices: [], n: 3 })).json()) as { suggestions: unknown[] }
    expect(ok.suggestions).toHaveLength(3)
    expect((await post('/draft/suggest', { format: 'mpl', choices: ['masha', 'masha'] })).status).toBe(422)
    expect((await post('/draft/suggest', { format: 'nope' })).status).toBe(422)
    expect((await post('/draft/suggest', { choices: ['not-a-hero'] })).status).toBe(422)
    expect((await post('/draft/suggest', { n: 0 })).status).toBe(422)
    expect((await post('/draft/suggest', { choices: 'x' })).status).toBe(422)
  })

  it('suggest includes the draft matchup', async () => {
    const picks = [...Array(6).fill('skip'), 'tigreal', 'x-borg', 'joy', 'ling'] // MPL: bp rp rp bp
    const body = (await (await post('/draft/suggest', { format: 'mpl', choices: picks })).json()) as {
      matchup: { verdict: string | null; blue: { plan: { type: string }[] } }
    }
    expect(['blue', 'red', 'even']).toContain(body.matchup.verdict)
    expect(body.matchup.blue.plan.some((t) => t.type === 'key_matchup')).toBe(true) // Ling counters X.Borg
  })

  it('suggest by lane', async () => {
    const lanes = new Map(heroesJson.heroes.map((h) => [h.slug, h.lanes]))
    const res = await post('/draft/suggest', { choices: [], n: 10, lane: 'Jungle' })
    const body = (await res.json()) as { suggestions: { slug: string }[] }
    for (const s of body.suggestions) expect(lanes.get(s.slug)).toContain('Jungle')
    expect((await post('/draft/suggest', { lane: null })).status).toBe(200) // null = any lane
    expect((await post('/draft/suggest', { lane: 'Top' })).status).toBe(422)
    expect((await post('/draft/suggest', { lane: 3 })).status).toBe(422)
  })

  it('rejects bodies FastAPI would reject, and odd requests', async () => {
    const raw = (body: string, type = 'application/json') =>
      handleApi(new Request('http://x/api/draft/suggest', { method: 'POST', body, headers: { 'Content-Type': type } }), deps())
    expect((await raw('{}', 'text/plain')).status).toBe(415) // no CORS-free cross-site POSTs
    for (const b of ['null', '[]', '{"format":null}', '{"choices":null}', 'not json']) expect((await raw(b)).status).toBe(422)
    expect((await raw(JSON.stringify({ choices: Array(5000).fill('masha') }))).status).toBe(413)
    expect((await get('/draft/suggest')).status).toBe(405)
    expect((await get('/heroes/%E0')).status).toBe(404)
    expect((await get('/heroes/')).status).toBe(200)
    const head = await handleApi(new Request('http://x/api/health', { method: 'HEAD' }), deps())
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  it('suggest after skipped bans', async () => {
    const body = (await (await post('/draft/suggest', { format: 'ranked', choices: Array(10).fill('skip'), n: 3 })).json()) as { step: unknown }
    expect(body.step).toEqual({ index: 10, side: 'blue', action: 'pick', simultaneous: false })
  })

  it('explain: 503 without a key, engine facts with one, cached', async () => {
    expect((await post('/draft/explain', { format: 'mpl', choices: [] })).status).toBe(503)
    const fake = new Fake()
    const d = deps(fake)
    const body = (await (await post('/draft/explain', { format: 'mpl', choices: [] }, d)).json()) as { explanation: string; suggestions: { name: string }[] }
    expect(body.explanation).toBe("Ban Masha, we can't let her through.")
    for (const s of body.suggestions) expect(fake.calls[0][1].content).toContain(`${s.name} (score`)
    await post('/draft/explain', { format: 'mpl', choices: [] }, d)
    expect(fake.calls).toHaveLength(1) // second answer came from the cache
    await post('/draft/explain', { format: 'mpl', choices: [], lane: 'Gold' }, d)
    expect(fake.calls).toHaveLength(2) // same position, different lane: a different answer
    expect(fake.calls[1][1].content).toContain('Gold lane options only')
  })

  it('explain hides enemy bans during blind ranked bans', async () => {
    const fake = new Fake()
    await post('/draft/explain', { format: 'ranked', choices: ['masha', 'marcel', 'argus', 'aulus', 'rafaela'] }, deps(fake))
    expect(fake.calls[0][1].content).not.toContain('Enemy bans')
  })

  it('explain retries once when the LLM invents numbers', async () => {
    const fake = new Fake(['Pick it, +9.9pp edge!', 'Pick it.'])
    const body = (await (await post('/draft/explain', {}, deps(fake))).json()) as { explanation: string }
    expect(body.explanation).toBe('Pick it.')
    expect(fake.calls).toHaveLength(2)
    expect(fake.calls[1].at(-1)!.content).toContain('9.9')
  })

  it('explain maps LLM errors to 429 and 502', async () => {
    const busy: Explainer = { complete: async () => { throw new LLMBusy() } }
    const broken: Explainer = { complete: async () => { throw new Error('network down') } }
    expect((await post('/draft/explain', {}, deps(busy))).status).toBe(429)
    expect((await post('/draft/explain', {}, deps(broken))).status).toBe(502)
  })
})
