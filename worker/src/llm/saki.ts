/**
 * Saki's voice: turn the engine's suggestions into coaching commentary (port of llm/saki.py).
 * The LLM never sees raw data and never chooses heroes. It gets a fact sheet built from
 * the engine's evidence and is told to use only those facts.
 */
import { report } from '../engine/comps'
import { teamTags, type GameData } from '../engine/data'
import { currentStep, formatOf, heroes, other, type DraftState } from '../engine/draft'
import { pyFloat, roundHalfEven } from '../engine/pyround'
import type { Evidence, Suggestion } from '../engine/scoring'

export const SYSTEM_PROMPT = `You are Saki, a sharp, confident Mobile Legends: Bang Bang draft coach.

You will get a FACT SHEET: the draft so far and the engine's top suggestions for the
current turn, each with the evidence behind it.

Rules:
- Use ONLY heroes and numbers from the fact sheet. Never invent stats, matchups or heroes.
- Copy numbers exactly as written. Only call one option better on a stat if its number is
  actually larger (+2.7pp is a bigger edge than +2.5pp).
- Recommend the #1 option first, then briefly mention 1-2 alternatives and when you'd prefer them.
- Explain in plain player language: who it counters, what lane it fills, which of our picks it
  pairs with in pro play, how it fits our team comp or beats theirs, what risk it carries.
- The team comps are Engage, Poke, Split, Catch and Protect. They are coaching advice: never
  say a comp guarantees a win.
- "pp" means win-rate percentage points gained in that matchup in ranked games.
- At most 100 words. No headings, no tables. Speak to the team as "we".
`

export interface Message { role: 'system' | 'user' | 'assistant'; content: string }

/** The provider is rate-limiting us (Groq free tier: ~1000 output tokens/minute). */
export class LLMBusy extends Error {}

/** Anything that turns chat messages into text. Tests use a fake one. */
export interface Explainer { complete(messages: Message[]): Promise<string> }

const names = (slugs: string[], data: GameData) => slugs.map((s) => data.heroes.get(s)!.name).join(', ') || 'none'

const TAG_WORDS: Record<string, string> = {
  initiator: 'an initiator', long_cc: 'long CC', aoe: 'AoE', burst: 'burst', range: 'range',
  spam: 'short cooldowns', mobile: 'mobility', early: 'early power', duelist: 'a duelist',
  flanker: 'a flanker', objective: 'objective control', scaling: 'a late-game carry',
  peel: 'peel', frontline: 'a frontline',
}
const tagList = (tags: string[]) => tags.map((t) => TAG_WORDS[t]).join(', ')
const title = (comp: unknown) => { const s = comp as string; return s[0].toUpperCase() + s.slice(1) }

function compLine(who: string, slugs: string[], data: GameData): string {
  const r = report(teamTags(data, slugs), data.typicalFit)
  if (!r.name) return `${who} comp: still open`
  return `${who} comp: ${title(r.name)}${r.missing.length ? ` (missing ${tagList(r.missing)})` : ''}`
}

function evidenceLine(e: Evidence, data: GameData): string | null {
  const name = (s: unknown) => data.heroes.get(s as string)!.name
  const pp = () => pyFloat(e.edge_pp as number)
  const lanes = () => (e.lanes as string[]).join('/')
  switch (e.type) {
    case 'counters': return `counters enemy ${name(e.hero)} (+${pp()}pp)`
    case 'countered_by': return `is countered by enemy ${name(e.hero)} (${pp()}pp against us)`
    case 'open_counter': return `risk: ${name(e.hero)} is still available and counters it (+${pp()}pp)`
    case 'fills_lane': return `fills a lane we still need (${lanes()})`
    case 'lane_taken': return `its lane is already covered (${lanes()})`
    case 'threatens': return `would counter our ${name(e.hero)} (+${pp()}pp)`
    case 'enemy_needs_lane': return `enemy still needs its lane (${lanes()})`
    case 'synergy':
      return `picked with our ${name(e.hero)} in ${e.games} ${e.source} games, won ${e.wins} (${roundHalfEven((100 * (e.wins as number)) / (e.games as number))}%)`
    case 'plan':
    case 'enemy_plan': {
      if (e.fits === 'no') return `doesn't fit our ${title(e.comp)} comp`
      const start = e.type === 'plan' ? 'builds towards our' : "would help the enemy's"
      const adds = e.adds as string[]
      return `${start} ${title(e.comp)} comp${adds.length ? `, adds ${tagList(adds)}` : ''}`
    }
    case 'wheel': {
      const adv = e.advantage as number
      const size = Math.abs(adv) === 2 ? 'big' : 'slight'
      const relation = adv > 0 ? `has a ${size} advantage over` : `is at a ${size} disadvantage to`
      return `moves us ${e.move}${e.move === 'away' ? ' from' : ''} ${title(e.comp)}, which ${relation} their ${title(e.enemy_comp)}`
    }
    case 'flex': return `flexible, fits ${(e.comps as string[]).map(title).join(', ')}`
    case 'untested': return `risk: pros hardly use it, picked/banned ${e.seen} times in ${e.games} pro games`
    case 'meta':
      return `ranked win rate ${pyFloat(e.win_rate as number)}%, picked/banned in ${roundHalfEven((e.pro_presence as number) * 100)}% of ${e.pro_games} ${e.source} games`
    default: return null
  }
}

export function buildMessages(state: DraftState, suggestions: Suggestion[], data: GameData, lane: string | null = null): Message[] {
  const step = currentStep(state)
  if (!step) throw new Error('draft is complete; nothing to explain')
  const us = step.side
  const them = other(us)
  const lines = [
    `Format: ${formatOf(state).name}`,
    `Current turn: ${us} side ${step.action.toUpperCase()}`,
    `Our picks: ${names(heroes(state, us, 'pick'), data)}`,
    `Enemy picks: ${names(heroes(state, them, 'pick'), data)}`,
    compLine('Our', heroes(state, us, 'pick'), data),
    compLine('Enemy', heroes(state, them, 'pick'), data),
    `Our bans: ${names(heroes(state, us, 'ban'), data)}`,
  ]
  // Ranked bans are blind: don't let Saki talk about enemy bans we couldn't see yet.
  if (!step.simultaneous) lines.push(`Enemy bans: ${names(heroes(state, them, 'ban'), data)}`)
  lines.push('')
  if (lane) lines.push(`The user asked for ${lane} lane options only.`)
  lines.push(`Engine's top ${step.action} options (higher score = better):`)
  suggestions.forEach((s, i) => {
    const facts = s.evidence.map((e) => evidenceLine(e, data)).filter((x): x is string => x !== null)
    lines.push(`${i + 1}. ${data.heroes.get(s.slug)!.name} (score ${pyFloat(s.score)}): ${facts.join('; ')}`)
  })
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: 'FACT SHEET\n' + lines.join('\n') },
  ]
}

const NUMBER_RE = /\d+(?:\.\d+)?/g

/** Numbers in Saki's reply that aren't in the fact sheet (ignoring small counts like "2 options"). */
export function unknownNumbers(text: string, factSheet: string): string[] {
  const allowed = new Set(factSheet.match(NUMBER_RE) ?? [])
  return (text.match(NUMBER_RE) ?? []).filter((n) => !allowed.has(n) && !(/^\d+$/.test(n) && Number(n) <= 5))
}

/** Ask for commentary; if it contains numbers we never gave it, ask once for a rewrite. */
export async function explain(explainer: Explainer, messages: Message[]): Promise<string> {
  let text = await explainer.complete(messages)
  const bad = unknownNumbers(text, messages[messages.length - 1].content)
  if (bad.length) {
    text = await explainer.complete([
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: `These numbers are not in the fact sheet: ${bad.join(', ')}. Rewrite using only numbers from the fact sheet.` },
    ])
  }
  return text
}

/** Calls Groq's OpenAI-compatible chat endpoint with fetch (no SDK needed in a Worker). */
export class GroqExplainer implements Explainer {
  constructor(private apiKey: string, private model: string) {}

  async complete(messages: Message[]): Promise<string> {
    const call = () => fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages, max_tokens: 300, temperature: 0.3 }),
      signal: AbortSignal.timeout(30_000),
    })
    let res = await call()
    // One retry for a short rate-limit wait or a server hiccup (the Python SDK retries too).
    const wait = res.status === 429 ? Number(res.headers.get('retry-after') ?? NaN) : res.status >= 500 ? 0.5 : NaN
    if (wait >= 0 && wait <= 2) {
      await new Promise((r) => setTimeout(r, wait * 1000))
      res = await call()
    }
    if (res.status === 429) throw new LLMBusy()
    if (!res.ok) throw new Error(`Groq returned ${res.status}`)
    const body = (await res.json()) as { choices: { message: { content: string | null } }[] }
    return (body.choices[0]?.message.content ?? '').trim()
  }
}
