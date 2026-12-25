// Types mirror backend/api/schemas.py. Keep them in sync when the API changes.

export type Side = 'blue' | 'red'
export type Action = 'ban' | 'pick'

export interface Hero {
  slug: string
  name: string
  roles: string[]
  lanes: string[]
  win_rate: number
  peak_phase: string | null
  weak_phase: string | null
  tags: string[] // what the hero does: initiator, burst, ... (backend/engine/comps.py)
  tags_checked: boolean // confirmed by the owner
}

export interface Step {
  index: number
  side: Side
  action: Action
  simultaneous: boolean
}

export interface DraftFormat {
  id: string
  name: string
  short: string // button label, e.g. "TOURNAMENT"
  test: boolean // test mode: shown apart from the main formats
  description: string
  steps: Step[]
  lanes?: Record<string, string[]> // heroes this format plays in fewer lanes than Hero.lanes
  win_rates?: Record<string, number> // heroes whose win rate differs from Hero.win_rate (current season only)
  counters?: boolean // false: this format has no counter data to trust
}

export interface Evidence {
  type: string
  hero?: string
  edge_pp?: number
  lanes?: string[]
  win_rate?: number
  pro_presence?: number
  pro_games?: number
  games?: number // synergy: pro games picked together
  seen?: number // untested: picks + bans in `games` pro games
  source?: string // which pro games: "MPL" or e.g. "S43 pro"
  wins?: number
  comp?: string // plan, enemy_plan, wheel: engage, poke, split, catch or protect
  adds?: string[] // plan, enemy_plan: missing tags the hero brings
  fits?: string // plan: "yes" or "no"
  enemy_comp?: string // wheel
  advantage?: number // wheel: comp against enemy_comp, -2..2
  move?: string // wheel: "towards" or "away"
  comps?: string[] // flex: comps the hero fits
}

export interface Suggestion {
  slug: string
  name: string
  score: number
  factors: Record<string, number>
  evidence: Evidence[]
}

/** A game-plan tip from the engine (see backend/engine/matchup.py for the types). */
export interface Tip {
  type: string
  phase?: string
  hero?: string
  target?: string
  edge_pp?: number
  heroes?: string[]
  enemies_weak?: string[]
  guards?: string[]
}

/** One side's team comp. name is null while it's still open. */
export interface CompReport {
  name: string | null
  shares: Record<string, number>
  missing: string[]
}

export interface SideReport {
  score: number
  factors: Record<string, number>
  evidence: Record<string, unknown>[]
  plan: Tip[]
  comp: CompReport
}

/** Whose draft is stronger, and how each side should play. Mirrors MatchupOut. */
export interface Matchup {
  blue: SideReport
  red: SideReport
  margin: number // blue's score minus red's
  verdict: Side | 'even' | null // null until both sides have picked
  comp_edge: number | null // blue's advantage on the comp wheel, -2..2; null until both comps are named
}

export interface SuggestOut {
  format: string
  done: boolean
  step: Step | null
  suggestions: Suggestion[]
  matchup: Matchup
}

export interface ExplainOut extends SuggestOut {
  explanation: string
  model: string
}

/** GET /heroes/{slug}: one hero's page. Mirrors HeroProfileOut in backend/api/schemas.py. */
export interface HeroProfile {
  slug: string
  name: string
  title: string
  roles: string[]
  lanes: string[]
  win_rate: number
  strong_against: { slug: string; name: string; edge_pp: number }[]
  countered_by: { slug: string; name: string; edge_pp: number }[]
  pro: { games: number; picks: number; bans: number; wins: number }
  duos: { slug: string; name: string; games: number; wins: number }[]
}

/** An error the API sent back on purpose, with a message we can show. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* not JSON: keep statusText */
    }
    throw new ApiError(res.status, detail)
  }
  return res.json() as Promise<T>
}

const post = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
})

export const getHeroes = () => call<Hero[]>('/heroes')
export const getHero = (slug: string, signal?: AbortSignal) =>
  call<HeroProfile>(`/heroes/${encodeURIComponent(slug)}`, { signal })
export const getFormats = () => call<DraftFormat[]>('/formats')

// lane: only suggest heroes who can play it (null = any lane). The server re-runs the engine.
export const suggest = (format: string, choices: string[], n: number, lane: string | null, signal?: AbortSignal) =>
  call<SuggestOut>('/draft/suggest', post({ format, choices, n, lane }, signal))

export const explain = (format: string, choices: string[], lane: string | null, signal?: AbortSignal) =>
  call<ExplainOut>('/draft/explain', post({ format, choices, n: 3, lane }, signal))
