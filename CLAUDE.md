# CLAUDE.md

Saki is an MLBB (Mobile Legends: Bang Bang) live draft simulator with an AI coach. Live at https://saki.melodysoftware.workers.dev (Cloudflare Workers). The old address https://saki-mocha.vercel.app permanently redirects there. See `PROJECT_OVERVIEW.md` for architecture, decisions, data sources and maintenance, and keep it updated when decisions change.

## Working with the owner
- The owner is **learning**. Explain each change: what it does, why, and any concept that may be new. Work in small steps rather than big drops.
- Commit directly to `main` (no PRs), with one logical change per commit. Ask before pushing.
- **No `Co-Authored-By` (or other AI attribution) lines in commit messages.** The owner doesn't want Claude in the GitHub contributors list.
- Ask before adding a new dependency, service, or paid resource. Hosting must stay on **free tiers**.

## Core rules
- **The engine decides and the LLM explains.** Pick/ban suggestions come from deterministic code in `backend/engine/`. The LLM (Groq) only gets the engine's output and turns it into commentary. Never let the LLM invent stats or choose heroes.
- **Hero slug is the canonical ID** (e.g. `x-borg`, `yi-sun-shin`). All data and API payloads reference heroes by slug, and display names come from `data/heroes.json`. Route all name matching through `normalize_name()`.
- Draft formats (Ranked, MPL) are **config data**, not hardcoded logic. They live in `backend/engine/formats.json`.
- Every suggestion's `factors` must add up to its `score`, and each factor needs `evidence` behind it. That evidence is the only thing the LLM gets to explain.
- Tune scoring through `WEIGHTS` in `scoring.py` (keep its docstring in sync) and per-format `pro_weight` / `synergy_weight` in `formats.json`. Pro data is MPL-only, so Ranked uses a low `pro_weight`.
- Team comps (Engage, Poke, Split, Catch, Protect) come from `data/hero_tags.json` + the rules in `comps.py`. When the owner says a hero's tags are wrong, edit that hero, set `checked: true`, then run the parity + all tests (the homepage example in `frontend/src/home.ts` may need a refresh). A new hero needs tags too. The backtest shows no signal for the wheel, so the UI calls it coaching advice.
- **5-stack uses only data from after the last season reset** (owner's rule): season games + `season_win_rates.json`, no counter edges. Don't add older data to it.
- Engine functions are pure (draft state in, ranked suggestions + score breakdown out) and have unit tests.
- The engine exists twice: Python (`backend/`, the reference) and its TypeScript port (`worker/src/`, what Cloudflare runs). Change both together, then `cd worker && npm run parity && npm test` (the parity test compares every number).
- Secrets live only in `.env` (`GROQ_API_KEY`, `GROQ_MODEL`, `ALLOWED_ORIGINS`). All `*.env` files are gitignored. Keep `.env.example` in sync. Never print the key.
- Groq free tier allows about 1000 output tokens/min (~7 Saki answers/min for the whole site). Saki's LLM commentary is **on demand only** (ASK SAKI button), and answers are cached per draft position. Never auto-call `/draft/explain`. The headline on Saki's card comes from the engine, not the LLM.
- `/draft/explain` re-runs the engine on the server and never trusts suggestions sent by the client. LLM tests use a fake explainer and must not call Groq.

## Layout
```
scraper/      mlbbhub.py → parse.py (counters), liquipedia.py → liquipedia_parse.py (pro games),
              names.py (normalize_name), paths.py (all file locations)
data/         committed clean JSON: heroes.json (from mlbbhub), pro_matches.json (MPL, from Liquipedia),
              hero_tags.json (what each hero does; hand-kept, `checked` = the owner confirmed it),
              season_matches.json (tournaments since the last season reset; only 5-stack uses it)
              season_win_rates.json (ranked win rates since that reset; only 5-stack uses it)
data/raw/     raw scrape dumps (gitignored; regenerate with the scrapers)
research/     legacy fine-tune notebook, rag_assistant.py, training dataset — not used by the site
backend/      engine/: formats.json (turn orders), data.py, draft.py, scoring.py (WEIGHTS), comps.py (team comps)
              api/: schemas.py, routes.py under /api; llm/saki.py: prompt, fact sheet, number guard
              main.py: FastAPI app + CORS; config.py: settings from env/.env
frontend/     React + Vite + TypeScript: src/api.ts (types mirror backend schemas), draft.ts,
              lanes.ts, evidence.ts (pure, tested in logic.test.ts), components/*, styles.css (theme variables)
              public/portraits/<slug>.jpg (optional; falls back to initials), from scripts/fetch-portraits.mjs
tests/        pytest; fixtures/ holds sample raw pages so tests run without data/raw/
worker/       Cloudflare Worker (TypeScript): src/engine/* + src/llm/saki.ts + src/api.ts = port of backend/;
              src/index.ts serves /api and frontend/dist; wrangler.jsonc; test/ (vitest, parity.test.ts)
scripts/      make_parity_fixtures.py: records Python engine output to worker/test/fixtures/parity.json
              backtest.py: checks the engine against real pro results
```
File paths go through `scraper/paths.py`. Never use bare relative filenames.

## Commands
Run everything from the repo root. Scripts are modules (`python -m scraper.x`) so that `from scraper...` imports work.
- Setup: `python -m venv .venv && source .venv/bin/activate && pip install -r requirements-dev.txt`
- Parse data: `python -m scraper.parse`
- Fill missing mlbbhub pages: `python -m scraper.mlbbhub` (full re-scrape after a patch or for a new hero: `--all`, ~4 min, then re-parse; heroes must share one snapshot date)
- Hero portraits (Moonton art, gitignored, never commit): `cd frontend && npm run portraits` (`-- --force` after a patch)
- Depth maps for the 3D hero cards (gitignored, optional, run after new portraits): see `scripts/make_depth_maps.py`
- Pro matches: `python -m scraper.liquipedia` (fetch) then `python -m scraper.liquipedia_parse`
  - Current-season games: add `--season` to both (re-run while M8 is on; pages and cutoff are in `scraper/liquipedia.py`)
  (Liquipedia aliases like `yss`/`val` resolve via their Module:HeroNames table, never guessed)
- Current-season win rates: `python -m scraper.season_rates` (weekly; refuses pre-reset data)
- Backtest: `python -m scripts.backtest` (`--source season` for current-season games). Run before and after changing `WEIGHTS` or scoring; results are in PROJECT_OVERVIEW.md
- Tests: `pytest`, `cd frontend && npm test` and `cd worker && npm test`. Run all three before pushing code changes.
- Deploy: **Cloudflare Workers** free plan: `cd worker && npm run deploy` (secret: `npx wrangler secret put GROQ_API_KEY`; local secrets in `worker/.dev.vars`, gitignored). Guide: PROJECT_OVERVIEW.md → Deployment
- Old host: `vercel.json` only redirects https://saki-mocha.vercel.app to the Cloudflare site (keeps old links working). Don't add services back. `requirements.txt` = server deps for the Python API (Docker/local); keep requests/pytest in `requirements-dev.txt`. `Dockerfile` = fallback for Docker hosts.
- Backend: `uvicorn backend.main:app --reload`, with docs at http://127.0.0.1:8000/docs
- Frontend dev: run the backend on :8000, then `cd frontend && npm run dev` (Vite proxies /api)
- Frontend tests/build: `cd frontend && npm test && npm run build`. A built `frontend/dist` is served by FastAPI at `/`

## Data sources
- mlbbhub.com `/counter/<slug>` pages: counter edges in win-rate percentage points ("pp"). Keep the polite delay between requests, never hit `/api/`, and credit mlbbhub in the UI.
- Liquipedia MPL wikitext: pro picks and bans (CC-BY-SA, so attribute it). Use a descriptive User-Agent and rate-limit requests.
- The parser must be checked against the site's own counts: each page states "N measured counters", and the tests should assert that parsed counts match.
