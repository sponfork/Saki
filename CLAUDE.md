# CLAUDE.md

Saki is an MLBB (Mobile Legends: Bang Bang) live draft simulator with an AI coach. See `PROJECT_OVERVIEW.md` for the product plan, decisions and roadmap, and keep it updated when decisions change.

## Working with the owner
- The owner is **learning**. Explain each change: what it does, why, and any concept that may be new. Work in small steps rather than big drops.
- Commit directly to `main` (no PRs), with one logical change per commit. Ask before pushing.
- Ask before adding a new dependency, service, or paid resource. Hosting must stay on **free tiers**.

## Core rules
- **The engine decides and the LLM explains.** Pick/ban suggestions come from deterministic code in `backend/engine/`. The LLM (Groq) only gets the engine's output and turns it into commentary. Never let the LLM invent stats or choose heroes.
- **Hero slug is the canonical ID** (e.g. `x-borg`, `yi-sun-shin`). All data and API payloads reference heroes by slug, and display names come from `data/heroes.json`. Route all name matching through `normalize_name()`.
- Draft formats (Ranked, MPL) are **config data**, not hardcoded logic.
- Engine functions are pure (draft state in, ranked suggestions + score breakdown out) and have unit tests.
- Secrets live only in `.env` (`GROQ_API_KEY`, `GROQ_MODEL`), which is gitignored. Keep `.env.example` in sync.

## Layout (target — see roadmap Phase 0)
```
scraper/      mlbbhub + liquipedia scrapers and parser (run offline, each patch)
data/         committed clean JSON (heroes.json, pro_matches.json); raw scrapes in data/raw/ (gitignored)
backend/      FastAPI app: engine/ (scoring), api/ (routes), llm/ (Groq client + Saki prompt)
frontend/     React + Vite + TypeScript draft board
research/     legacy fine-tune notebook, rag_assistant.py, training dataset — not used by the site
tests/        pytest
```

## Commands
_Fill in as each phase lands._
- Setup: `python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt`
- Parse data: `python -m scraper.parse` (re-scrape only when a new patch lands: `python -m scraper.mlbbhub`)
- Tests: `pytest`
- Backend: `uvicorn backend.main:app --reload`
- Frontend: `cd frontend && npm install && npm run dev`

## Data sources
- mlbbhub.com `/counter/<slug>` pages: counter edges in win-rate percentage points ("pp"). Keep the polite delay between requests, never hit `/api/`, and credit mlbbhub in the UI.
- Liquipedia MPL wikitext: pro picks and bans (CC-BY-SA, so attribute it). Use a descriptive User-Agent and rate-limit requests.
- The parser must be checked against the site's own counts: each page states "N measured counters", and the tests should assert that parsed counts match.
