# Saki: Project Overview

Live site: **https://saki.melodysoftware.workers.dev** (Cloudflare Workers, since December 2026). The old address https://saki-mocha.vercel.app redirects there.

This document explains what Saki is, how it is built, why it is built that way, and how to
maintain it. For a quick start, see `README.md`. For contributor rules, see `CLAUDE.md`.

## 1. What Saki is

Saki is a **live draft simulator for Mobile Legends: Bang Bang (MLBB) with an AI coach**. A user
plays through a full pick/ban draft in **Tournament (MPL)** or **Ranked** format. At every step Saki:

1. **Ranks candidate picks and bans with deterministic code**, using measured counter data from
   ranked games. The numbers are exact, never generated.
2. **Shows why**: each suggestion breaks down into counters, risk of being countered, lane fit and
   meta. A lane board shows where each pick fits.
3. **Explains the options in a coach's voice on request** ("Ask Saki"), using an LLM that only sees
   the engine's facts.

Saki **stores no user data**: no accounts, cookies, analytics or database. The draft lives in the
browser tab. As with any website, the host (Cloudflare; Vercel before) keeps standard request logs, and fonts load
from Google Fonts, so both see a visitor's IP address.

## 2. Architecture

```
            ┌──────────── offline, once per game patch ─────────────┐
            │ scraper/mlbbhub.py → parse.py        → data/heroes.json        (counters)
            │ scraper/liquipedia.py → liquipedia_parse.py → data/pro_matches.json (MPL games)
            └────────────────────────────────────────────────────────┘
                                         │
 backend/ (FastAPI, Python)              ▼
   engine/   formats.json   draft turn orders (MPL, Ranked, test mode Ranked 5-stack) as data
             data.py        hero lookup, edge(a, b) in win-rate points, MPL pick/ban stats
             draft.py       draft state = the list of choices; legality checks
             scoring.py     pick/ban scores = sum of named factors + evidence
   llm/      saki.py        fact sheet → Groq LLM → commentary; number guard
   api/      routes.py      GET /api/heroes, /api/heroes/{slug}, /api/formats · POST /api/draft/suggest, /api/draft/explain
                                         │
 worker/ (Cloudflare Worker, TypeScript): the same engine + API, ported; checked by a parity test
                                         │
 frontend/ (React + Vite + TypeScript)   ▼
   Phase timeline · 5v5 face-off · Saki card · "Why these picks" bars · Lane board · Hero grid
```

### Key design decisions

| Decision | Why |
|---|---|
| **The engine decides; the LLM only explains** | LLMs misread and invent numbers. Every suggestion's `factors` add up to its `score`, each has `evidence`, and that evidence is the only input the LLM gets. A guard re-asks once if the reply contains a number that isn't in the fact sheet. |
| **The headline on Saki's card comes from the engine** | It is instant, free and always exact. The LLM commentary underneath is optional. |
| **LLM commentary is on demand and cached** | Groq's free tier allows about 1,000 output tokens per minute (~7 answers/minute for the whole site). Answers are cached per draft position. |
| **Hero slug is the single ID** | Sources spell heroes differently (`X.Borg`, `x-borg`, `xb`). Everything is keyed by slug through `normalize_name()`. Liquipedia aliases resolve through Liquipedia's own `Module:HeroNames` table, never by guessing. |
| **Draft formats are data** | MPL (ban 3 each, picks 1-2-2-1, ban 2 each, picks 1-2-1) and Ranked (10 blind bans, picks 1-2-2-2-2-1) live in `formats.json`. A new format needs no code. |
| **Pro data is weighted per format** | All pro data comes from MPL, so it counts fully in MPL (`pro_weight` 1.0) and much less in Ranked (0.25). Duo synergy has its own weight, see below. |
| **Synergy = pro duos with 10+ games** | A pick gets `synergy` points for each ally it was picked with in at least `min_synergy_games` (per format, default 10) MPL games: 0.15 per % their win rate together was above 50% (raised from 0.05, which changed the top pick in only 9% of simulated MPL positions; 0.15 changes 44%), x the format's `synergy_weight` (defaults to `pro_weight`). Ranked sets it to 1.0, so duos count fully there (top pick changes in 31% of simulated positions, was 7%) without boosting pro-meta heroes; the records are still MPL ones. A duo with a losing record counts against the pick. Smaller samples are ignored because one or two results swing them too far (most pairs in 557 games are rare); 370 pairs qualify, worth −6.14 to +6.0 each. Bans don't use synergy yet. |
| **Ranked 5-stack is a test mode** | For a pro team queuing ranked together to practise drafts. The game fixes the ranked order, so it uses Ranked's steps; only the scoring differs. Sides are fluid (no "your side" setting): whoever is on turn is the stack. **Picks** use `pro_weight` 1.0 (you draft by the pro meta), **bans** use `enemy_pro_weight` 0.25 (a ban denies the enemy, and a ranked enemy doesn't draft by the pro meta). Formats without `enemy_pro_weight` use `pro_weight` for both. `"test": true` in `formats.json` puts its button (5-STACK, dashed, TEST tag) after the main two and leaves it out of the homepage's format count. |
| **5-stack learns from the current season only (experiment)** | `"pro_data": "season"` in `formats.json` swaps the 557 MPL games for `data/season_matches.json`: tier 1-3 tournament games since the Season 43 reset (patch 2.2.38, December 16, 2026; counted from the 17th). It started with 72 games (M8 Wildcard, IESF, ML Masters); EPL SEA, the level just below MPL, brought it to 116 on December 26, 2026. That is still a rough read: duos need 5 games together (`min_synergy_games`) and count half (`synergy_weight` 0.5). **Nothing from before the reset is used** (owner's decision, December 25, 2026): ranked win rates come from `data/season_win_rates.json` (mlbbhub's statistics page, last 7 days, all ranks; the scraper refuses a window that starts before the reset). Hero counters and game phases are left out: mlbbhub doesn't say which days they cover, and this few games can't measure matchups. Evidence names its source ("S43 pro" instead of "MPL"). Hero pages stay on MPL. MDL Indonesia/Philippines are the same level as EPL SEA, but their last seasons ended before the reset; add their pages to `SEASON_PAGES` when the next ones start. Tier 4-5 community cups are left out. |
| **Tournament and 5-stack use the lanes pros play** | mlbbhub lists lanes from normal ranked games (Aulus: Jungle/EXP), but pro presence comes from the lane pros use (Aulus: Jungle in all 32 season picks), so 5-stack suggested him for EXP on the strength of his jungle games. Liquipedia lists picks in lane order (EXP, Jungle, Mid, Gold, Roam), so with 10+ picks a hero loses any listed lane that is under 10% of them (`played_lanes`, `MIN_LANE_SHARE` in `data.py`). If a drafted team only fits together with a dropped lane (Aulus + Fanny), that lane counts again (`team_lanes`), for either side. `/formats` sends the shorter lane lists so the lane board agrees with the engine. Tournament does the same with the MPL games (`"pro_data": "mpl_pro_lanes"`): Harley (Jungle/Mid) was Jungle in all 49 MPL picks, yet was suggested as a Mid next to another jungler. We first left MPL out, thinking its pages follow the order less strictly; checking showed Jungle and Gold heroes match 99% of the time, and the misses are real pro lane swaps (Belerick EXP, Cici Gold, Rafaela Mid). Lanes mlbbhub doesn't list are not added yet. Ranked keeps the mlbbhub lanes. |
| **No lane conflicts in suggestions** | Without a lane filter, a pick suggestion must take a lane the team still needs; before, a big counter could outweigh the -4 penalty. "Fills" evidence names only the open lanes. With a filter you asked for that lane, so conflicts show with their penalty. Bans follow the same rule once the enemy has picks (Tournament's second ban phase): a hero with no open lane on their team isn't suggested; before, about a third of those ban suggestions were such heroes. |
| **Untested heroes** | A strong ranked counter isn't automatically a tournament pick (Argus into Guinevere: 2 appearances in 629 pro games). In Tournament and 5-stack a hero with under 10 picks + bans across all our pro games (MPL + season) loses up to 6 points; 5-stack counts season games only, with a limit of 3 (`untested_below`), because the sample is small (`untested`, `untested_weight` in `formats.json`). Ranked is unaffected, and so are 5-stack bans, because a ranked enemy may well pick Argus. The 6, 10 and 3 are judgment calls, not fitted to results. |
| **Format labels are data** | Each format has a required `short` button label in `formats.json` (TOURNAMENT, RANKED, 5-STACK). The UI has no format ids hardcoded. |
| **The server re-checks everything** | The browser only sends the list of choices. The server replays it, rejects illegal moves, and never accepts stats or suggestions from the client. |
| **Bans are optional** | A ban step can be filled with `"skip"` (SKIP BAN / SKIP TO PICKS buttons), so users can enter picks without knowing the bans. `skip` is never a hero: it is left out of `taken()` and `heroes()`, and the server rejects it on a pick step. |
| **Hero pages** | `/heroes` and `/hero/<slug>` (react-router) show each hero's ranked counters (top 10 each way, from mlbbhub edges) and "pro duos": heroes picked on the same MPL team in 2+ games, with that team's record. Duos are labelled as small samples, not proven synergy. Data comes from `GET /api/heroes/{slug}` (`engine/profile.py`, pure). Descriptions are limited to facts in the data files: no LLM text. |
| **Homepage at `/`, draft board at `/draft`** | `/` is a landing page (`pages/Home.tsx`): what Saki is, a playable example draft, how it works, and "the engine decides, Saki explains". Designed in Figma (file "Saki — Homepage") and approved by the `design-head` reviewer agent (`.claude/agents/design-head.md`) before it was built. Hero and format counts come from the API; the pro-games count and the example draft live in `home.ts` and are checked against the data files by `home.test.ts`, so the page can't state something untrue. The example (bans skipped, blue to make pick 5) lets visitors try the engine's real top 3 and carry the draft over to `/draft` through router state. Its saved picks are the engine's exact output: `home.test.ts` re-runs the TypeScript engine and fails if they go stale after a re-scrape. |
| **Previewing a hero** | Hover (80 ms), keyboard focus or a 350 ms long press on a grid hero or a why row sets one `preview` in `App.tsx`, which drives three things together: the dock at the bottom (score, every factor, evidence), the lane-board hint, and `+4.1` / `−2.0` chips on drafted portraits. A tap or click still picks at once. The board asks for 20 suggestions (the API maximum) so the dock can explain them; heroes outside that use their hero-page counters, cached per hero. Those lists stop at ten, so the dock never says "no counters". |
| **3D hero cards** | Hero pages show the portrait as a card that tilts towards the pointer (`HeroCard3D.tsx`, CSS 3D). A WebGL shader (`DepthPortrait.tsx`, no library) also moves near parts of the art more than far ones, using a depth map per hero made offline by `scripts/make_depth_maps.py` (Depth Anything V2 Small). The maps sit next to the portraits, gitignored, about 1 MB in total, and are uploaded with the build, so **deploy from a machine that has them**. Without a map, WebGL or motion, the plain portrait shows. Real game models were rejected: they are Moonton's files. Kept off the draft board, where speed matters. |
| **Keyboard drafting** | Ctrl/Cmd+K jumps to the hero search, Enter picks the outlined first match, Ctrl/Cmd+Z undoes. Single-key shortcuts (1/2/3 to lock) were rejected: a stray key would commit a pick. |
| **Team comps** | Each hero has hand-kept tags (`data/hero_tags.json`: initiator, burst, peel...). `engine/comps.py` turns them into five comps (Engage, Poke, Split, Catch, Protect) and a wheel of which beats which, after [Lav's video](https://www.youtube.com/watch?v=8I8pkqUY1kY). It adds the `plan`, `wheel` and `flex` pick factors and the `enemy_plan` ban factor, times the format's `comp_weight` (Tournament and 5-stack 1.0, Ranked 0.5). Tags were drafted by Claude and get corrected as the owner uses the engine. Design: `docs/superpowers/specs/2026-12-24-team-comps-design.md`. |
| **Draft matchup** | Below the panels, "DRAFT MATCHUP" says whose draft is stronger and gives each side a game plan. It comes from the engine (`engine/matchup.py`, ported to `worker/src/engine/matchup.ts`): each side scores its picks with the same WEIGHTS as suggestions (counter edges into enemy picks, lane clashes, ranked win rate; no pro presence, since popularity isn't strength). A margin under 2 points is "even". Plan tips are facts from the data (peak/weak phases, biggest counter edges both ways, role mix such as Tank + Mage or 2+ Assassins); the frontend (`matchup.ts`) only words them. It is labelled a draft edge, not a win prediction. No LLM involved. |
| **"Arena" look** | Dark esports-dashboard style taken from popular free Figma Community templates: indigo surfaces, violet brand gradient, true blue vs red sides, gold for Saki's picks, dashed orange for threats, Barlow Condensed headings, rounded cards and pill chips. Everything is driven by the tokens at the top of `styles.css`. Approved by the `design-head` reviewer (8.5/10). It was built in code, not Figma, because the Figma MCP's free Starter plan has a monthly call limit. |
| **Motion with restraint** | Animations use `motion` (motion.dev) through `LazyMotion` + `m.*`, so the engine loads as a separate chunk after first paint. Signature moments: a pick locking into its hex (spring + team-colour flash) and a ban slamming in with a slash; smaller touches: turn hand-off, why-rows re-ranking (layout animation), score bars growing, Saki's headline revealing word by word, route fades. Picks register instantly: animation only decorates them. `MotionConfig reducedMotion="user"` plus CSS media queries honour reduced-motion settings. Only transform/opacity are animated. |
| **API-hosted LLM, not the fine-tuned 7B** | The fine-tune's training set was templated (every answer had the same two sentences), so it learned a format, not draft reasoning. A strong hosted model plus a strict prompt does better. The experiment is kept in `research/`. |

### Scoring (backend/engine/scoring.py)

Edges are win-rate percentage points ("pp") gained in a matchup, typically 1.5 to 5.

- **Pick** for team S, candidate c: `counters` (+Σ how much c beats enemy picks) · `countered`
  (−Σ how much enemy picks beat c) · `exposure` (−0.5 × the strongest counter to c that is still
  available, while the enemy has picks left) · `lane` (+3 if c fills a lane S still needs, −4 if not;
  dual-lane heroes count for either lane) · `plan` (fits our comp and fills its gaps) · `wheel` (moves us
  towards comps that beat theirs) · `flex` (fits several comps, first two picks only) · `meta` (+0.3 per % ranked win rate above 50, + pro presence).
- **Ban**: `threat` (+Σ how much c beats S's picks) · `enemy_lane` (+1 if the enemy still needs c's
  lane) · `enemy_plan` (would complete their comp) · `meta` (with pro presence weighted higher).
- **Lane filter**: `suggest(..., lane="Jungle")` (API: `"lane"` in the request body; UI: the lane chips
  in "Why these picks") ranks only heroes who can play that lane. It never changes a score, it only
  narrows the list. ASK SAKI sends the lane too, and the server caches one answer per position + lane.

The weights in `WEIGHTS` are a first guess, not fitted to results. Compare before and after a change
with the backtest below.

### Backtest (scripts/backtest.py)

`python -m scripts.backtest` scores real pro drafts with the matchup engine and checks who won.
Result on December 25, 2026, after the full re-scrape that added Dori (557 MPL Season 18 games):

| Check | Result |
|---|---|
| Engine's favourite won (426 games that weren't "even") | 51.2% ± 4.7 |
| Always guessing blue (all 557 games) | 54.4% ± 4.1 |
| Counters, AUC (0.5 = coin flip) | 0.502 ± 0.048 |
| Ranked win rate, AUC | 0.581 ± 0.048 |
| Team comp wheel, AUC | 0.496 ± 0.048 |
| Pro duos / presence, AUC (learned on the older half, tested on the newer) | 0.482 / 0.485 ± 0.068 |

So the verdict shows no skill at pro level yet, and ranked win rate is the only part with a signal.
The comp wheel shows none either, so the site calls it coaching advice and keeps it out of the verdict.
Limits: team strength is ignored, hero stats are newer than the games, and it judges finished drafts
rather than single suggestions.

## 3. Data sources

| Source | What we use | Notes |
|---|---|---|
| [mlbbhub.com](https://mlbbhub.com) `/counter/<hero>` | Counter and "strong against" edges, role, lane, ranked win rate, game-phase strength | Allowed by `robots.txt` (the `/api/` paths are disallowed and never used). 1 request/second. Credited on the site. The parser checks every list against the count the page states. Since the December 2026 redesign the lists come from the JSON inside each page, so no browser is needed. The site now measures about twice as many matchups (986 → 1,870), so counters weigh more in Tournament and Ranked scores. |
| [Liquipedia](https://liquipedia.net/mobilelegends) | 557 MPL Season 18 games (ID, PH, MY; regular season 444 + playoffs 113): picks, bans, sides, winner. Game counts are checked against Liquipedia's statistics pages in a test; two wiki typos (a hero banned twice in one game) are dropped by the parser with a warning | CC-BY-SA 3.0. Identifying User-Agent, 2.5 s between requests. Credited on the site. |
| Moonton's official hero list (behind mobilelegends.com/en/hero) | Hero portraits | Art © Moonton. Downloaded at build time, **not stored in git**. If it fails, the UI shows initials. |
| [Groq](https://groq.com) | LLM for Saki's commentary (`qwen/qwen3.8-27b` by default, set with `GROQ_MODEL`) | The key is set only as an environment variable. |

Saki is a fan project, **not affiliated with Moonton**. MIT covers the code only, not game assets or third-party data.

## 4. Maintenance

**After a game patch** (new heroes or balance changes):

```bash
python -m scraper.mlbbhub --all && python -m scraper.parse          # counters (~4 min)
python -m scraper.liquipedia && python -m scraper.liquipedia_parse  # pro games, when a new season ends
python -m scraper.season_rates                                  # current-season win rates (5-stack), re-run weekly
python -m scraper.liquipedia --season && python -m scraper.liquipedia_parse --season  # current-season games (5-stack); after a reset, update SEASON_PAGES/SEASON_FROM
(cd frontend && npm run portraits -- --force)                       # local portraits
pytest && (cd frontend && npm test)
(cd worker && npm run parity && npm test)                           # TS engine still matches
git add data worker/test/fixtures && git commit -m "Refresh data for patch X" && git push
```

The parser fails loudly if a page's count doesn't match what was parsed, and the data tests fail if
pages from different scrapes are mixed. If a hero's page names no lane at all (Minotaur, Dec 2026 layout), the parser stops
and asks for it in `scraper/lane_overrides.json`, a small hand-kept file; a lane on the page always wins. To add a Liquipedia tournament, add its page to `PAGES` in
`scraper/liquipedia.py`.

**Tests:** run them before pushing code changes. Nothing needs to run on a schedule: the live site has
no state to check.

## 5. Deployment (Cloudflare Workers)

Saki moved from Vercel (whose free Hobby plan is **non-commercial only**) to **Cloudflare
Workers' free plan**, which allows commercial use (100,000 requests/day). One Worker serves everything:

| Path | Served by |
|---|---|
| `/api/*` | `worker/src` (TypeScript port of the engine, Saki's prompt and the API) |
| everything else | `frontend/dist` as static assets; unknown paths like `/hero/aamon` get `index.html` (SPA fallback) |

Config: `worker/wrangler.jsonc`. There is no CORS: the site and API share one origin.

**Two engines, one truth.** The Python engine (`backend/`) stays the reference: the scrapers and
`pytest` use it, and `scripts/make_parity_fixtures.py` records its output for 765 draft positions
(every format, random and top picks, skipped bans) and every hero profile. `worker/test/parity.test.ts`
checks the TypeScript engine gives the same suggestions, scores, evidence, fact sheets and profiles,
number for number. `worker/src/engine/pyround.ts` copies Python's rounding and float printing.
**After changing the engine, WEIGHTS, formats.json or the data: update both engines, run
`cd worker && npm run parity && npm test`.**

**Local run:** `cd frontend && npm run build`, then `cd worker && npm run dev` (http://localhost:8787).
For Saki's commentary locally, put `GROQ_API_KEY=...` in `worker/.dev.vars` (gitignored).

**First deploy (needs your Cloudflare account):**
1. `cd worker && npx wrangler login` (opens the browser).
2. `npx wrangler secret put GROQ_API_KEY` (paste the key when asked; it is stored encrypted, never in git).
3. `npm run deploy` (downloads portraits, builds the frontend, uploads the Worker). The site appears at
   `https://saki.<your-subdomain>.workers.dev`. A custom domain can be added in the Cloudflare dashboard.
4. Later deploys: `npm run deploy` again, or connect the GitHub repo in the dashboard (Workers Builds)
   to deploy on every push.

**Troubleshooting:** `npx wrangler tail` streams live logs. "Saki's commentary is off" means the
`GROQ_API_KEY` secret is missing. "Saki is busy" means the Groq per-minute limit was hit.

**Before going commercial, check the data rights:** hero portraits are Moonton's art; mlbbhub's terms
must allow commercial use of their counter data; Liquipedia data is CC-BY-SA (credit it and share the
derived data under the same license).

**Vercel (old host):** the Vercel project now only serves a permanent (308) redirect from
https://saki-mocha.vercel.app/* to the same path on the Cloudflare site, so old links and bookmarks keep
working (`vercel.json`). It builds nothing. A `Dockerfile` is kept as a fallback for Docker hosts.

## 6. Project history

The project started as a CLI RAG assistant plus a Colab LoRA fine-tune, and was rebuilt in November 2026:

1. **Data fixes:** the original regex parser kept 318 of 947 counter matchups, merged names
   ("Benedetta and X.Borg"), and mismatched spellings. The rewrite reads each ranked list line by line and
   checks it against the counts the page states. 7 heroes missing from the scrape were added, and the
   Liquipedia parser stopped truncating names (`x.borg` → `x`).
2. **Engine and API:** deterministic scoring with explainable factors, MPL and Ranked formats, and FastAPI with tests.
3. **Frontend:** three visual directions were mocked up. The chosen one combines a coach's-board layout
   (lane board, gain/risk bars) with a neon HUD look.
4. **Deployment:** Hugging Face Docker Spaces turned out to be paid-only, so the site moved to Vercel.
5. **Cloudflare (December 2026):** Vercel's free plan forbids commercial use, so the engine and API were ported to a
   TypeScript Cloudflare Worker, checked against the Python engine by a parity test. Hero pages, optional bans and a
   polish pass (focus rings, phone bar, loading state, accessibility) shipped at the same time.

## 7. Ideas for later

- **More synergy:** picks now use MPL duos (see decisions). Bans could also deny the enemy's best duo,
  and Moonton's official hero records list each hero's best teammates (`relation.assist`), a ranked-sized sample.
- Show small portraits instead of initials in ban slots (two heroes can share initials).
- More pro tournaments, and tuning `WEIGHTS` against pro draft outcomes.
- A scheduled data refresh (e.g. a GitHub Action), and CI that runs the tests on every push.
