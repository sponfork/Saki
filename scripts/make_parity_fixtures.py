"""Record what the Python engine says for many draft positions, so the TypeScript
port in worker/ can be checked against it number for number.

    python -m scripts.make_parity_fixtures      (or: cd worker && npm run parity)

Re-run after changing the engine, WEIGHTS, formats.json or the data files, then run
`cd worker && npm test`. Output: worker/test/fixtures/parity.json
"""
import json
import random

from backend.engine import SKIP, FORMATS, LANES, apply, current_step, hero_profile, load_game_data, matchup, new_draft, suggest
from backend.llm.saki import build_messages
from scraper.paths import ROOT

OUT = ROOT / "worker" / "test" / "fixtures" / "parity.json"
DRAFTS_PER_FORMAT = 10
N = 15          # suggestions recorded per position (enough to cover ties further down)
SHEET_N = 8     # suggestions in the recorded fact sheet (explain uses up to 5)


def suggestion_dict(s):
    return {"slug": s.slug, "score": s.score, "factors": s.factors, "evidence": s.evidence}


def main():
    data = load_game_data()
    rng = random.Random(7)   # fixed seed: same fixtures every run
    positions = []
    for fid in FORMATS:
        data = load_game_data(FORMATS[fid].pro_data)
        for d in range(DRAFTS_PER_FORMAT):
            state = new_draft(fid)
            while True:
                sug = suggest(state, data, N)
                step = current_step(state)
                entry = {"format": fid, "choices": list(state.choices),
                         "suggestions": [suggestion_dict(s) for s in sug]}
                if step is not None:
                    entry["fact_sheet"] = build_messages(state, sug[:SHEET_N], data)[-1]["content"]
                positions.append(entry)
                if step is None:
                    break
                # Mix of choices: Saki's top pick, a random legal hero, and skipped bans
                # (draft 0 skips every ban; the others skip some, including mid-way through blind bans).
                if step.action == "ban" and (d == 0 or rng.random() < 0.2):
                    hero = SKIP
                elif rng.random() < 0.5:
                    hero = sug[0].slug
                else:
                    hero = rng.choice(sorted(h for h in data.heroes if h not in state.taken()))
                state = apply(state, hero, data)
    # Hand-picked: lots of two-lane heroes on both teams (lane-coverage search has to branch).
    flex = [h for h in data.heroes if len(data.heroes[h].lanes) > 1]
    for fid in FORMATS:
        data = load_game_data(FORMATS[fid].pro_data)
        state = new_draft(fid)
        while current_step(state) is not None:
            step = current_step(state)
            options = [h for h in flex if h not in state.taken()] if step.action == "pick" else [SKIP]
            state = apply(state, options[0] if options else suggest(state, data, 1)[0].slug, data)
            sug = suggest(state, data, N)
            entry = {"format": fid, "choices": list(state.choices), "suggestions": [suggestion_dict(s) for s in sug]}
            if current_step(state) is not None:
                entry["fact_sheet"] = build_messages(state, sug[:SHEET_N], data)[-1]["content"]
            positions.append(entry)

    # Lane filter: every lane, at a few points of each draft (start, mid, late).
    lane_positions = [p for p in positions if p["choices"] and len(p["choices"]) % 7 == 0][:12]
    for p in lane_positions + [{"format": fid, "choices": []} for fid in FORMATS]:
        data = load_game_data(FORMATS[p["format"]].pro_data)
        state = new_draft(p["format"])
        for c in p["choices"]:
            state = apply(state, c, data)
        for lane in LANES:
            sug = suggest(state, data, N, lane=lane)
            entry = {"format": p["format"], "choices": list(state.choices), "lane": lane,
                     "suggestions": [suggestion_dict(s) for s in sug]}
            if current_step(state) is not None:
                entry["fact_sheet"] = build_messages(state, sug[:SHEET_N], data, lane)[-1]["content"]
            positions.append(entry)

    # Draft comparison at every position (positions repeat across lanes; that's fine).
    for p in positions:
        data = load_game_data(FORMATS[p["format"]].pro_data)
        state = new_draft(p["format"])
        for c in p["choices"]:
            state = apply(state, c, data)
        p["matchup"] = matchup(state, data)

    data = load_game_data()
    profiles = {slug: hero_profile(slug, data) for slug in data.heroes}
    OUT.write_text(json.dumps({"positions": positions, "profiles": profiles}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(positions)} positions and {len(profiles)} profiles to {OUT}")


if __name__ == "__main__":
    main()
