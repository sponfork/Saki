# Saki // Draft

**A live draft simulator for Mobile Legends: Bang Bang, with an AI coach.**

**Live: https://saki.melodysoftware.workers.dev**

Run a full pick/ban draft in **Tournament (MPL)** or **Ranked** format. At every step Saki ranks
the best picks and bans from real ranked counter data, shows *why* (what each hero counters, which
lane it fills, what could counter it back), and can talk you through the options in a coach's voice.

## How it works

```
mlbbhub.com counter pages ─┐
Liquipedia MPL games ──────┼─► data/*.json ─► engine (pure Python) ─► FastAPI ─► React draft board
Moonton hero list ─────────┘                         │                    │
                                                     └── fact sheet ─► Groq LLM ─► "Saki" commentary
```

- **The engine decides, the LLM explains.** Suggestions come from deterministic code
  (`backend/engine/`). Each score is a sum of named factors: counters, risk of being countered, lane fill,
  and meta (ranked win rate plus MPL pick/ban presence). The LLM only receives those facts, and a
  guard re-asks it if it uses a number that isn't in them.
- **Data:** 133 heroes, about 980 measured counter matchups from ranked games, and 557 MPL Season 18 games (regular season + playoffs).
- **Formats** are data (`backend/engine/formats.json`): MPL is 3 bans, picks 1-2-2-1, 2 bans, picks 1-2-1.
  Ranked is 10 blind bans, then picks 1-2-2-2-2-1.

## Run it locally

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt && playwright install chromium
cp .env.example .env            # add your GROQ_API_KEY (optional: the site works without it)
cd frontend && npm install && npm run portraits && npm run build && cd ..   # portraits are optional
uvicorn backend.main:app --reload   # open http://127.0.0.1:8000
```

Tests: `pytest` (backend), `cd frontend && npm test`, and `cd worker && npm test`.
For frontend work, use `npm run dev` (port 5173) while the backend runs.

## Deploy (Cloudflare Workers, free plan)

One Worker (`worker/`) serves the built React site and the `/api` (a TypeScript port of the engine,
kept identical to the Python one by a parity test). Commercial use is allowed on the free plan.

```bash
cd worker && npm install
npx wrangler login && npx wrangler secret put GROQ_API_KEY
npm run deploy        # portraits + frontend build + upload
```

Local: `cd frontend && npm run build`, then `cd worker && npm run dev`. Tests: `cd worker && npm test`.
Step-by-step: `PROJECT_OVERVIEW.md` → Deployment. `vercel.json` only redirects the old Vercel address here. A `Dockerfile` remains as a fallback.

## Refreshing data after a game patch

```bash
python -m scraper.mlbbhub --all && python -m scraper.parse          # counters
python -m scraper.liquipedia && python -m scraper.liquipedia_parse  # pro games
(cd frontend && npm run portraits -- --force)                       # portraits
pytest
(cd worker && npm run parity && npm test)                         # TS engine still matches
```

## Project layout

| Path | What |
|---|---|
| `scraper/` | Scrapers and parsers that build `data/` |
| `data/` | `heroes.json` (counters), `pro_matches.json` (MPL games) |
| `backend/` | FastAPI app: `engine/` (scoring), `api/`, `llm/` (Saki's prompt) |
| `frontend/` | React + Vite + TypeScript site: draft board, hero pages |
| `worker/` | Cloudflare Worker: TypeScript port of the engine + API, serves the site |
| `scripts/` | `make_parity_fixtures.py`: records Python engine output for the Worker parity test |
| `research/` | Earlier experiments: fine-tuned 7B notebook, RAG CLI (not used by the site) |

## Credits

- Counter data: [mlbbhub.com](https://mlbbhub.com) (ranked matchup data)
- Pro match data: [Liquipedia](https://liquipedia.net/mobilelegends), CC-BY-SA 3.0
- Hero portraits: official art from [mobilelegends.com](https://www.mobilelegends.com), © Moonton (not stored in this repo)
- Commentary: [Groq](https://groq.com) API

**Fan project. Not affiliated with or endorsed by Moonton.** Mobile Legends: Bang Bang is a trademark of Moonton.
Code is MIT licensed (see `LICENSE`). The license doesn't cover game assets or third-party data.
