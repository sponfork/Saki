/**
 * Saki on Cloudflare Workers. One Worker serves the whole site:
 *   /api/*      -> this code (the draft engine + Saki's commentary)
 *   everything  -> the built React app in frontend/dist (Cloudflare "static assets"),
 *                  with unknown paths like /hero/aamon falling back to index.html.
 * See wrangler.jsonc for that wiring.
 */
import heroesJson from '../../data/heroes.json'
import proJson from '../../data/pro_matches.json'
import seasonJson from '../../data/season_matches.json'
import seasonRates from '../../data/season_win_rates.json'
import tagsJson from '../../data/hero_tags.json'
import { handleApi, type Deps } from './api'
import { buildGameData } from './engine/data'
import { GroqExplainer } from './llm/saki'

export interface Env {
  ASSETS: Fetcher
  GROQ_API_KEY?: string // secret: `wrangler secret put GROQ_API_KEY` (or .dev.vars locally)
  GROQ_MODEL?: string
}

// Built once per Worker instance and reused across requests (like lru_cache in Python).
const data = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never, undefined, false)
const proLanesData = buildGameData(heroesJson as never, proJson as never, tagsJson as never, [proJson, seasonJson] as never)
const seasonData = buildGameData(heroesJson as never, seasonJson as never, tagsJson as never, [seasonJson] as never, seasonRates)
const cache = new Map<string, string>()

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const model = env.GROQ_MODEL || 'qwen/qwen3.8-27b'
      const deps: Deps = {
        data, proLanesData, seasonData, model, cache,
        explainer: env.GROQ_API_KEY ? new GroqExplainer(env.GROQ_API_KEY, model) : null,
      }
      return handleApi(request, deps)
    }
    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
