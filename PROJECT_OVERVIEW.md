# Saki — Project Overview

> Working document. Decisions marked **(decided)** were agreed with the project owner; items marked **(open)** still need an answer.

## 1. What Saki is

Saki is a **live MLBB draft simulator with an AI coach**. A user runs through a full pick/ban draft (Ranked or MPL tournament format). At every step, Saki:

1. **Ranks candidate picks/bans with deterministic code** using real counter data (exact numbers, no hallucination).
2. **Explains the top suggestions in Saki's coaching voice** via a hosted LLM (Groq API), which is given only the numbers the engine computed.

## 2. Decisions so far

| Topic | Decision |
|---|---|
| Product | Live 5v5 draft simulator with pick + ban suggestions **(decided)** |
| Draft formats | Both Ranked and Tournament (MPL), selectable **(decided)** |
| Suggestion logic | Deterministic scoring engine; LLM only explains **(decided)** |
| Engine factors | Counters vs enemy, avoid being countered, role/lane balance, ban suggestions **(decided)** |
| Team synergy | **Dropped for v1.** mlbbhub.com has no synergy data (checked: no synergy pages or fields). Possible later stretch: co-pick win rates from Liquipedia pro matches. |
| LLM | Hosted API only (Groq) **(decided)**; the persona comes from the system prompt |
| Fine-tuned 7B | Moved to `research/`, not used by the website **(decided)** |
| Stack | FastAPI (Python) backend + React (Vite + TypeScript) frontend **(decided)** |
| Hosting | One **Hugging Face Docker Space** (free): FastAPI serves the API and the built React site at one URL. Groq key goes in the Space secrets. Free Spaces sleep after ~48h without visitors and wake on the next visit. **(decided 2026-11-29, replaces Vercel + Render)** |
| Data freshness | Re-scrape manually each patch, commit the cleaned JSON **(decided)** |
| Git | Commit directly to `main` on `sponfork/Saki` **(decided)** |
| Visual design | "Coach's Board ideas in the Neon HUD look" **(decided 2026-11-29)**: near-black background, cut-corner panels, Chakra Petch + Inter fonts, blue side cyan `#22D3EE`, red side orange `#FB923C`, risk rose `#FB7185`. Key pieces: phase timeline, 5v5 hex face-off, Saki card, "why these picks" gain/risk bars, lane board, badged hero grid. Mockups: https://claude.ai/artifact/5Cg4LjE9X6kTdEGjy15nFm (desktop + phone) |
| Hero portraits | Official MLBB art, downloaded once and served from our own site (no hotlinking), with the footer "Fan project. Not affiliated with Moonton." **(decided)** Source: Moonton's official hero list behind mobilelegends.com/en/hero (`scraper/portraits.py`, 133/133 matched, 500×500 JPEGs). Files are gitignored; the Docker build downloads them. |

## 3. Current state (review, 2026-11-29)

### What exists
- `data-scraper.py`: Playwright scraper for `mlbbhub.com/counter/<hero>` pages, writing `mlbb_raw_stats.json` (126 heroes).
- `parser.py`: regex parser that writes `mlbb_heroes_clean.json`.
- `rag_assistant.py`: CLI that matches a hero name in the query and sends its counter data to Groq (`qwen/qwen3.8-27b`).
- `Tensor_converter.ipynb`: Colab notebook that LoRA-fine-tunes Qwen2.5-7B and runs a Gradio demo.
- In `~/Projects` (not in the repo): `liquipedia_scraper.py`, `Batched_liquipedia_data.py`, `liquipedia_parsed_matches.json` (113 MPL S18 playoff games from ID/PH/MY with picks and bans), and `saki_training_dataset.jsonl` (113 rows).

### Problems found
1. **The parser loses ~66% of the data.** The site lists 947 counter matchups and only 318 survive. Example: Silvanna has 17 counters and 5 are kept; Belerick (+3.1, ranked #3) is missing. The regex targets summary sentences instead of the ranked list.
2. **Merged names**: entries such as `"Benedetta and X.Borg"` and `"Hilda and Lapu-Lapu"` are stored as one hero with one score.
3. **Name mismatches**: hero names come from URL slugs (`X Borg`, `Yi Sun Shin`, `Lapu Lapu`) while counter names keep their real spelling (`X.Borg`, `Yi Sun-shin`, `Lapu-Lapu`). Angela, Khaleed and Kimmy appear as counters but have no hero entry.
4. **Unused data in the raw scrape**: "heroes X is strong against", role and lane of each counter, hero role, overall win rate, and game-phase strength (early/mid/late).
5. **The README's dual-model pipeline isn't implemented.** The 27B CLI and the 7B notebook are separate.
6. **The fine-tune training data is templated.** All 113 assistant replies are the same two-sentence template with hero names filled in, so the 7B model learned a format, not draft reasoning. This is why the website uses an API model with a good system prompt.
7. **The RAG lookup is fragile**: it matches the first substring only, falls back to dumping 20 random heroes, and reloads the JSON on every query.
8. **Housekeeping**: no `requirements.txt`, no tests, an empty `mlbb_heroes.json`, the raw scrape is committed, and the model ID is hardcoded.

### Data source notes
- mlbbhub.com `robots.txt` allows `/counter/*` and disallows `/api/`. Keep the polite delay and credit mlbbhub on the site. **(open)** Read their ToS before the public launch.
- Liquipedia's content is CC-BY-SA, and their API terms ask for a descriptive User-Agent and rate limiting. Credit them if pro data is shown.

## 4. Target architecture

```
scraper/ (offline, run each patch)
  mlbbhub counter pages ──► raw JSON ──► parser ──► data/heroes.json
  liquipedia MPL games  ──► data/pro_matches.json   (pick/ban rates)
                                   │
backend/ (FastAPI)                 ▼
  engine/   pure functions: score_picks(draft_state), score_bans(draft_state)
  api/      POST /suggest  → ranked candidates + score breakdown
            POST /explain  → Saki's commentary (Groq), given the engine output
            GET  /heroes   → hero list for the UI
                                   │
frontend/ (React + Vite + TS)      ▼
  Draft board: format picker, ban/pick slots for both sides, hero grid,
  suggestion panel (numbers), "Ask Saki" explanation panel
```

### Clean hero data shape (proposed)
```json
{
  "slug": "x-borg",
  "name": "X.Borg",
  "role": "Fighter",
  "lanes": ["EXP"],
  "win_rate": 50.1,
  "peak_phase": "late",
  "countered_by":   [{"slug": "khufra", "edge_pp": 3.4}],
  "strong_against": [{"slug": "aamon",  "edge_pp": 2.8}]
}
```
The canonical key is the **slug**, and every reference uses slugs. A single `normalize_name()` handles spellings like `X.Borg`/`x borg`/`xborg`.

### Scoring engine (first version, weights to tune)
For each available hero `c` (not picked or banned):
- `+ Σ edge(c beats enemy_i)`: c counters enemy picks
- `− Σ edge(enemy_i beats c)`: avoid picks that are already countered
- `+ role_bonus` when c fills a lane our team is missing, and a big penalty for a duplicate lane
- Ban score: pro ban/pick rate + threat to our current picks (`Σ edge(c beats ally_i)`)

The engine returns a breakdown per candidate so both the UI and the LLM can show *why* a hero is suggested.

### Draft formats
Store each format as **config data** (an ordered list of `(side, action)` steps), not code. **(open)** Check the exact current sequences in-game before encoding them:
- Ranked (Mythic): 5 bans per side over two ban phases, alternating picks.
- Tournament (MPL): ban 3 / pick 3 / ban 2 / pick 2 per side, with the standard blue/red order.

## 5. Roadmap

Each phase ends with something runnable, and is committed to `main`.

- **Phase 0 — Repo cleanup** ✅ (2026-11-29): new folder layout, `requirements.txt`, `.env.example`, move the notebook and CLI to `research/`, bring the Liquipedia scripts and data in from `~/Projects`, delete the empty `mlbb_heroes.json`.
- **Phase 1 — Fix the data** ✅ (2026-11-29): 133 heroes, 988 counter + 992 strong-against edges; 113 pro games with blue/red sides and names fixed via Liquipedia's alias table; 27 tests. Original plan: rewrite the parser on the existing raw scrape (no re-scrape needed), normalize names, parse strong-against, roles, lanes and win rate. Add tests that check parsed counts against the site's own "N measured counters" (target: 947 counters).
- **Phase 2 — Engine** (✅ 2026-11-29 for MPL; Ranked format waiting for its turn order): draft state model, format configs, pick and ban scoring, unit tests.
- **Phase 3 — API** ✅ (2026-11-29: /api/heroes, /formats, /draft/suggest, /draft/explain; number guard re-asks once if Saki uses a number that isn't in the fact sheet): FastAPI endpoints, CORS, Groq `/explain` with a Saki system prompt, model ID from env.
- **Phase 4 — Frontend** ✅ (2026-11-29: built from the chosen design, desktop and phone; Saki commentary is on demand because of Groq's free-tier limit; portraits still to source): draft board UI that talks to the API.
- **Phase 5 — Deploy** (Dockerfile ✅, tested with a hand-run copy of its steps since there's no Docker here; Space setup: see the Deploy guide below): plus a README rewrite with mlbbhub/Liquipedia credits.
- **Later / stretch**: synergy from Moonton's official hero records (`relation.assist` = best teammates; also `strong`/`weak`), or from pro co-picks; more pro tournaments, a scheduled re-scrape, revisiting fine-tuning with real (non-templated) training data.

## 6. Open questions
- Check mlbbhub's ToS for public reuse.
- ~~MPL draft sequence~~ confirmed by the owner (2026-11-29). **Ranked sequence still needed.**
- ~~Mixed snapshot dates~~ fixed: full re-scrape 2026-11-29, all pages dated Nov 27, 2026.
- ~~Groq model ID~~ `qwen/qwen3.8-27b` checked on Groq (2026-11-29).
- `~/Projects/main` is an unknown compiled binary. What is it, and does it belong to Saki?

## Deploy guide: Hugging Face Space

One Docker Space serves the API and the site. Free hardware (CPU basic) is plenty. Free Spaces
sleep after ~48 hours without visitors and wake (slowly) on the next visit.

1. **Create the Space:** https://huggingface.co/new-space
   - Name: e.g. `saki-draft`. SDK: **Docker** (Blank template). Hardware: **CPU basic (free)**. Visibility: Public.
2. **Add the key:** Space → *Settings* → *Variables and secrets* → **New secret**
   - `GROQ_API_KEY` = your Groq key. Optional **variable**: `GROQ_MODEL` = `qwen/qwen3.8-27b`.
   - Never commit the key. The Space passes it to the app as an environment variable.
3. **Get a token:** https://huggingface.co/settings/tokens → new token with **Write** access.
4. **Push the code** (from the repo root):
   ```bash
   git remote add space https://huggingface.co/spaces/<your-hf-username>/saki-draft
   git push --force space main   # username = HF username, password = the token
   ```
   `--force` is only needed the first time, to replace the starter commit Hugging Face creates.
   After that use `git push space main` (and `git push origin main` for GitHub, as usual).
5. **Watch it build:** the Space page shows *Building* (a few minutes; portraits download at 1/s),
   then *Running*. Your site is at `https://<your-hf-username>-saki-draft.hf.space`.

Troubleshooting: the *Logs* tab shows build and runtime output. "Saki's commentary is off" means
the `GROQ_API_KEY` secret is missing; add it and click *Restart Space*.
