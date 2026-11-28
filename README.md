---
title: Saki Draft Coach
emoji: 🎯
colorFrom: blue
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: Live MLBB draft simulator with an AI coach
---

# Saki // Draft

**A live draft simulator for Mobile Legends: Bang Bang, with an AI coach.**

Run a full pick/ban draft in **Tournament (MPL)** or **Ranked** format. At every step Saki ranks
the best picks and bans from real ranked counter data, shows *why* (what each hero counters, which
lane it fills, what could counter it back), and can talk you through the options in a coach's voice.

> The block at the top of this file configures the Hugging Face Space. GitHub shows it as a small table.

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
- **Data:** 133 heroes, about 980 measured counter matchups from ranked games, and 113 MPL Season 18 playoff games.
- **Formats** are data (`backend/engine/formats.json`): MPL is 3 bans, picks 1-2-2-1, 2 bans, picks 1-2-1.
  Ranked is 10 blind bans, then picks 1-2-2-2-2-1.

## Run it locally

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt && playwright install chromium
cp .env.example .env            # add your GROQ_API_KEY (optional: the site works without it)
python -m scraper.portraits     # optional: official hero portraits

cd frontend && npm install && npm run build && cd ..
uvicorn backend.main:app --reload   # open http://127.0.0.1:8000
```

Tests: `pytest` (backend) and `cd frontend && npm test`.
For frontend work, use `npm run dev` (port 5173) while the backend runs.

## Deploy (Hugging Face Space)

The `Dockerfile` builds the React site, installs the server, downloads portraits, and serves
everything on port 7860. Add `GROQ_API_KEY` as a **secret** in the Space settings. See
`PROJECT_OVERVIEW.md` for the step-by-step guide.

## Refreshing data after a game patch

```bash
python -m scraper.mlbbhub --all && python -m scraper.parse          # counters
python -m scraper.liquipedia && python -m scraper.liquipedia_parse  # pro games
python -m scraper.portraits --force                                 # portraits
pytest
```

## Project layout

| Path | What |
|---|---|
| `scraper/` | Scrapers and parsers that build `data/` |
| `data/` | `heroes.json` (counters), `pro_matches.json` (MPL games) |
| `backend/` | FastAPI app: `engine/` (scoring), `api/`, `llm/` (Saki's prompt) |
| `frontend/` | React + Vite + TypeScript draft board |
| `research/` | Earlier experiments: fine-tuned 7B notebook, RAG CLI (not used by the site) |

## Credits

- Counter data: [mlbbhub.com](https://mlbbhub.com) (ranked matchup data)
- Pro match data: [Liquipedia](https://liquipedia.net/mobilelegends), CC-BY-SA 3.0
- Hero portraits: official art from [mobilelegends.com](https://www.mobilelegends.com), © Moonton (not stored in this repo)
- Commentary: [Groq](https://groq.com) API

**Fan project. Not affiliated with or endorsed by Moonton.** Mobile Legends: Bang Bang is a trademark of Moonton.
Code is MIT licensed (see `LICENSE`). The license doesn't cover game assets or third-party data.
