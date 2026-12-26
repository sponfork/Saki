"""Engine tests. Most use a tiny made-up dataset so expected results are easy to reason about."""
import json

import pytest

from backend.engine import SKIP, DraftError, hero_profile, FORMATS, apply, current_step, load_game_data, new_draft, suggest
from backend.engine.data import build_game_data
from backend.engine.draft import DraftState
from backend.engine.scoring import lanes_covered, score_pick, team_lanes


def hero(slug, lanes, wr=50.0, countered_by=(), strong_against=()):
    return {"slug": slug, "name": slug.title(), "roles": ["Fighter"], "lanes": lanes, "win_rate": wr,
            "countered_by": [{"slug": s, "edge_pp": e} for s, e in countered_by],
            "strong_against": [{"slug": s, "edge_pp": e} for s, e in strong_against]}


@pytest.fixture
def toy():
    # "killer" beats "target" by 4pp. "blocker" shares Jungle with "jungler".
    return build_game_data({"heroes": [
        hero("target", ["Mid"], countered_by=[("killer", 4.0)]),
        hero("killer", ["EXP"]),
        hero("jungler", ["Jungle"]),
        hero("blocker", ["Jungle"]),
        hero("gold", ["Gold"]),
        hero("roam", ["Roam"]),
        hero("flex", ["EXP", "Roam"]),
    ]})


# --- formats ---------------------------------------------------------------

def test_mpl_format_matches_spec():
    steps = FORMATS["mpl"].steps
    assert len(steps) == 20
    order = [f"{s.side[0]}{s.action[0]}" for s in steps]  # e.g. "bb" = blue ban
    assert order == ["bb", "rb", "bb", "rb", "bb", "rb",
                     "bp", "rp", "rp", "bp", "bp", "rp",
                     "rb", "bb", "rb", "bb",
                     "rp", "bp", "bp", "rp"]


def test_ranked_stack_uses_ranked_order_with_split_weights():
    stack, ranked = FORMATS["ranked_stack"], FORMATS["ranked"]
    assert stack.steps == ranked.steps                 # the game fixes the ranked order
    assert (stack.pro_weight, stack.enemy_pro_weight) == (1.0, 0.25)
    for fid in ("mpl", "ranked"):                      # no enemy weight given: same as pro_weight
        assert FORMATS[fid].enemy_pro_weight == FORMATS[fid].pro_weight


# --- draft state -----------------------------------------------------------

def test_apply_and_turns(toy):
    s = new_draft("mpl")
    assert (current_step(s).side, current_step(s).action) == ("blue", "ban")
    s = apply(s, "target", toy)
    assert current_step(s).side == "red"
    assert s.heroes("blue", "ban") == ["target"]


def test_illegal_moves(toy):
    s = apply(new_draft("mpl"), "target", toy)
    with pytest.raises(DraftError):
        apply(s, "target", toy)          # already banned
    with pytest.raises(DraftError):
        apply(s, "nobody", toy)          # unknown hero
    with pytest.raises(DraftError):
        new_draft("nonsense")


def test_skip_bans(toy):
    s = new_draft("mpl")
    for _ in range(6):                   # skip the whole first ban phase
        s = apply(s, SKIP, toy)
    assert current_step(s).action == "pick"
    assert s.heroes("blue", "ban") == [] and s.taken() == set()
    with pytest.raises(DraftError):
        apply(s, SKIP, toy)              # picks can't be skipped
    s = apply(s, "target", toy)
    assert s.heroes("blue", "pick") == ["target"]


def test_apply_does_not_mutate(toy):
    s = new_draft("mpl")
    apply(s, "target", toy)
    assert s.choices == ()


# --- lanes -----------------------------------------------------------------

def test_lanes_covered_uses_flex_heroes():
    # flex (EXP/Roam) can take Roam because EXP is already taken.
    assert lanes_covered([("EXP",), ("EXP", "Roam")]) == 2
    assert lanes_covered([("Jungle",), ("Jungle",)]) == 1
    assert lanes_covered([]) == 0


# --- scoring ---------------------------------------------------------------

def test_counter_pick_ranks_first(toy):
    # The toy set is too small to play 6 real bans, so build the state directly:
    # 6 placeholder bans, then blue picks "target"; now it's red's pick.
    s = DraftState("mpl", ("a", "b", "c", "d", "e", "f", "target"))
    killer = score_pick(s, "red", "killer", toy)
    assert killer.factors["counters"] == 4.0
    assert "countered" not in killer.factors  # zero factors are dropped
    assert {"type": "counters", "hero": "target", "edge_pp": 4.0} in killer.evidence
    assert killer.score > score_pick(s, "red", "jungler", toy).score


def test_duplicate_lane_penalised(toy):
    # red has picked jungler at step 8; red picks again at step 9.
    s = DraftState("mpl", ("a", "b", "c", "d", "e", "f", "target", "jungler"))
    assert score_pick(s, "red", "blocker", toy).factors["lane"] < 0   # Jungle again
    assert score_pick(s, "red", "gold", toy).factors["lane"] > 0      # new lane


def test_lane_filter(toy):
    s = new_draft("mpl")
    # Only heroes who can play EXP, and the two-lane "flex" counts.
    assert {x.slug for x in suggest(s, toy, 10, lane="EXP")} == {"killer", "flex"}
    # Filtering never changes a hero's score, it only narrows the list.
    every = {x.slug: x.score for x in suggest(s, toy, 10)}
    assert all(every[x.slug] == x.score for x in suggest(s, toy, 10, lane="Jungle"))
    with pytest.raises(ValueError):
        suggest(s, toy, 5, lane="Top")


# --- real data smoke test --------------------------------------------------

def test_full_auto_draft_on_real_data():
    """Always take the top suggestion; the draft must finish legally with 5 picks per side."""
    data = load_game_data()
    s = new_draft("mpl")
    while current_step(s):
        top = suggest(s, data, n=3)
        assert top, "no suggestions"
        assert top[0].score == round(sum(top[0].factors.values()), 2)
        s = apply(s, top[0].slug, data)
    assert len(s.heroes("blue", "pick")) == len(s.heroes("red", "pick")) == 5
    assert len(set(s.choices)) == 20
    for side in ("blue", "red"):
        lanes = [data.heroes[h].lanes for h in s.heroes(side, "pick")]
        assert lanes_covered(lanes) == 5, f"{side} ended with a missing lane"


def test_suggest_is_deterministic():
    data = load_game_data()
    s = new_draft("mpl")
    assert [x.slug for x in suggest(s, data)] == [x.slug for x in suggest(s, data)]


def test_ranked_format_matches_spec():
    steps = FORMATS["ranked"].steps
    bans, picks = steps[:10], steps[10:]
    assert all(s.action == "ban" and s.simultaneous for s in bans)
    assert sum(s.side == "blue" for s in bans) == sum(s.side == "red" for s in bans) == 5
    # 1-2-2-2-2-1 snake, blue first
    assert [s.side[0] for s in picks] == list("brrbbrrbbr")
    assert all(not s.simultaneous for s in picks)


def test_full_auto_draft_ranked():
    data = load_game_data()
    s = new_draft("ranked")
    while current_step(s):
        s = apply(s, suggest(s, data, n=1)[0].slug, data)
    assert len(s.heroes("blue", "ban")) == len(s.heroes("red", "ban")) == 5
    assert len(set(s.choices)) == 20


def test_pro_weight_per_format():
    """Pro data is MPL-only, so it should count for less in ranked."""
    from backend.engine.scoring import score_ban
    data = load_game_data()
    hero = max(data.heroes, key=data.presence)  # most picked/banned pro hero
    mpl = score_ban(new_draft("mpl"), "blue", hero, data).factors["meta"]
    ranked = score_ban(new_draft("ranked"), "blue", hero, data).factors["meta"]
    assert FORMATS["mpl"].pro_weight > FORMATS["ranked"].pro_weight
    assert mpl > ranked


def test_ranked_stack_picks_like_pros_bans_like_ranked():
    """Your picks follow the pro meta (1.0); bans deny a ranked enemy, so they use 0.25."""
    from backend.engine.scoring import score_ban
    data = load_game_data()
    hero = max(data.heroes, key=data.presence)
    picks = ["skip"] * 10  # skip the blind bans to reach the first pick
    stack_pick = score_pick(DraftState("ranked_stack", tuple(picks)), "blue", hero, data).factors["meta"]
    mpl_pick = score_pick(DraftState("mpl", ()), "blue", hero, data).factors["meta"]
    assert stack_pick == mpl_pick
    stack_ban = score_ban(new_draft("ranked_stack"), "blue", hero, data).factors["meta"]
    ranked_ban = score_ban(new_draft("ranked"), "blue", hero, data).factors["meta"]
    assert stack_ban == ranked_ban


# --- hero profile ----------------------------------------------------------

def test_hero_profile_counters_and_duos():
    data = build_game_data(
        {"heroes": [hero("target", ["Mid"], countered_by=[("killer", 4.0)]),
                    hero("killer", ["EXP"]), hero("gold", ["Gold"]), hero("roam", ["Roam"])]},
        {"games": [
            {"winner": "blue", "blue": {"picks": ["target", "gold", "roam"], "bans": []},
             "red": {"picks": ["killer"], "bans": []}},
            {"winner": "red", "blue": {"picks": ["killer"], "bans": ["roam"]},
             "red": {"picks": ["gold", "target"], "bans": []}},
        ]})
    p = hero_profile("target", data)
    assert p["countered_by"] == [{"slug": "killer", "name": "Killer", "edge_pp": 4.0}]
    assert hero_profile("killer", data)["strong_against"] == [{"slug": "target", "name": "Target", "edge_pp": 4.0}]
    assert p["duos"] == [{"slug": "gold", "name": "Gold", "games": 2, "wins": 2}]   # roam: 1 game, below the minimum
    assert p["pro"] == {"games": 2, "picks": 2, "bans": 0, "wins": 2}


# --- synergy ---------------------------------------------------------------

MIN_SYNERGY_GAMES = FORMATS["mpl"].min_synergy_games


def _duo_data(games_together: int, wins_together: int):
    """'target' and 'gold' on the same pro team `games_together` times, winning `wins_together`."""
    games = [{"winner": "blue" if i < wins_together else "red",
              "blue": {"picks": ["target", "gold"], "bans": []},
              "red": {"picks": ["killer"], "bans": []}} for i in range(games_together)]
    return build_game_data({"heroes": [hero("target", ["Mid"]), hero("gold", ["Gold"]),
                                       hero("killer", ["EXP"]), hero("roam", ["Roam"])]},
                           {"games": games})


def _blue_has_gold(fmt="mpl"):
    # MPL order: 6 bans, then blue's first pick (gold), red picks twice, then blue picks.
    return DraftState(fmt, ("a", "b", "c", "d", "e", "f", "gold", "killer", "roam"))


def test_synergy_counts_pro_duos_with_enough_games():
    from backend.engine.scoring import WEIGHTS
    data = _duo_data(MIN_SYNERGY_GAMES, MIN_SYNERGY_GAMES)  # won every game together
    s = score_pick(_blue_has_gold(), "blue", "target", data)
    assert s.factors["synergy"] == round(WEIGHTS["synergy"] * 50, 2)  # 100% win rate = 50 points above 50%
    assert {"type": "synergy", "hero": "gold", "games": MIN_SYNERGY_GAMES, "wins": MIN_SYNERGY_GAMES,
            "source": "MPL"} in s.evidence
    assert s.score == round(sum(s.factors.values()), 2)


def test_synergy_ignores_duos_below_the_minimum():
    data = _duo_data(MIN_SYNERGY_GAMES - 1, MIN_SYNERGY_GAMES - 1)
    s = score_pick(_blue_has_gold(), "blue", "target", data)
    assert "synergy" not in s.factors
    assert not [e for e in s.evidence if e["type"] == "synergy"]


def test_losing_duo_is_negative_and_ranked_counts_it_fully():
    data = _duo_data(MIN_SYNERGY_GAMES, 0)  # lost every game together
    mpl = score_pick(_blue_has_gold(), "blue", "target", data).factors["synergy"]
    assert mpl < 0
    ranked_state = DraftState("ranked", ("a",) * 10 + ("gold", "killer", "roam"))
    ranked = score_pick(ranked_state, "blue", "target", data).factors["synergy"]
    assert ranked == mpl  # ranked's synergy_weight is 1.0, though its pro_weight is 0.25
    assert FORMATS["ranked"].synergy_weight > FORMATS["ranked"].pro_weight
    assert FORMATS["mpl"].synergy_weight == FORMATS["mpl"].pro_weight  # not set: same as pro_weight


def test_strong_duo_outweighs_a_typical_counter_edge():
    """Synergy has to be big enough to change picks, not just break ties."""
    from backend.engine.scoring import WEIGHTS
    data = _duo_data(10, 7)  # a 70% duo
    synergy = score_pick(_blue_has_gold(), "blue", "target", data).factors["synergy"]
    assert synergy > WEIGHTS["counters"] * 2.5


def test_lanes_pros_never_play_are_dropped():
    heroes = {"heroes": [hero("flex", ["Jungle", "EXP"]), hero("rare", ["Jungle", "EXP"]), hero("odd", ["Mid", "Roam"]),
                         *(hero(x, ["Gold"]) for x in "abcd")]}
    def game(jungler): return {"winner": "blue", "blue": {"picks": ["a", jungler, "b", "c", "odd"], "bans": []},
                               "red": {"picks": [], "bans": []}}
    games = [game("flex")] * 10 + [game("rare")] * 9
    lanes = lambda pro, **kw: {s: h.lanes for s, h in build_game_data(heroes, pro, **kw).heroes.items()}
    got = lanes({"picks_in_lane_order": True, "games": games})
    assert got["flex"] == ("Jungle",)                 # 10 picks, never EXP
    assert got["rare"] == ("Jungle", "EXP")           # 9 picks: too few to say
    assert got["odd"] == ("Roam",)
    assert got["a"] == ("Gold",)                      # never seen in any listed lane: keep the list
    assert lanes({"games": games})["flex"] == ("Jungle", "EXP")  # order not known to be lanes
    assert lanes({"picks_in_lane_order": True, "games": games}, pro_lanes=False)["flex"] == ("Jungle", "EXP")


def test_a_lane_pros_rarely_play_is_dropped():
    heroes = {"heroes": [hero("flex", ["Jungle", "EXP"]), *(hero(x, ["Gold"]) for x in "abcd")]}
    def game(*picks): return {"winner": "blue", "blue": {"picks": list(picks), "bans": []}, "red": {"picks": [], "bans": []}}
    def lanes(exp, jungle):
        games = [game("flex", "a", "b", "c", "d")] * exp + [game("a", "flex", "b", "c", "d")] * jungle
        return build_game_data(heroes, {"picks_in_lane_order": True, "games": games}).heroes["flex"].lanes
    assert lanes(exp=1, jungle=19) == ("Jungle",)          # 5%: a one-off
    assert lanes(exp=2, jungle=18) == ("Jungle", "EXP")    # 10%: a flex


def test_stack_does_not_suggest_aulus_for_exp():
    data = load_game_data("season")
    exp = [s.slug for s in suggest(new_draft("ranked_stack"), data, len(data.heroes), lane="EXP")]
    jungle = [s.slug for s in suggest(new_draft("ranked_stack"), data, len(data.heroes), lane="Jungle")]
    assert "aulus" not in exp and "aulus" in jungle
    assert load_game_data().heroes["aulus"].lanes == ("Jungle", "EXP")  # Ranked keeps the ranked lanes


def test_tournament_uses_the_lanes_pros_play():
    """Harley: Jungle in all 49 MPL picks, so next to another jungler he isn't a Mid, he's a clash."""
    data = load_game_data(FORMATS["mpl"].pro_data)
    assert data.heroes["harley"].lanes == ("Jungle",)
    assert data.heroes["gloo"].lanes == ("Roam",)             # 1 EXP game in 96 doesn't make him a flex
    assert data.heroes["alice"].lanes == ("EXP", "Jungle")    # 30% Jungle: a real flex
    state = DraftState("mpl", (SKIP,) * 6 + ("suyou",))
    state = apply(apply(state, "atlas", data), "kimmy", data)  # blue has a jungler and picks again
    assert score_pick(state, "blue", "harley", data).factors["lane"] < 0
    assert "harley" not in [s.slug for s in suggest(state, data, len(data.heroes))]
    assert load_game_data(FORMATS["ranked"].pro_data).heroes["harley"].lanes == ("Jungle", "Mid")


def test_late_bans_skip_heroes_the_enemy_has_no_lane_for():
    data = load_game_data(FORMATS["mpl"].pro_data)
    # Blue: Suyou (Jungle), Lukas (EXP), Bruno (Gold). Red bans first in the second ban phase.
    state = DraftState("mpl", (SKIP,) * 6 + ("suyou", "atlas", "kimmy", "lukas", "bruno", "eudora"))
    assert (current_step(state).side, current_step(state).action) == ("red", "ban")
    top = suggest(state, data, len(data.heroes))
    assert top and all({"Mid", "Roam"} & set(data.heroes[s.slug].lanes) for s in top)
    # You can still ask for a lane they have covered.
    assert suggest(state, data, 5, lane="Jungle")
    # First ban phase: nobody has picked, so every hero is a candidate.
    assert len(suggest(new_draft("mpl"), data, len(data.heroes))) == len(data.heroes)


def _stack_picks(data, *picks):
    return DraftState("ranked_stack", (SKIP,) * 10 + picks)


def test_heroes_pros_never_use_are_not_tournament_picks():
    """Argus counters Guinevere, but pros picked him twice in 629 games."""
    mpl = load_game_data()
    argus = score_pick(DraftState("mpl", (SKIP,) * 6 + ("guinevere",)), "red", "argus", mpl)
    assert argus.factors["counters"] > 0 and argus.factors["untested"] < -4
    data = load_game_data("season")
    state = _stack_picks(data, "guinevere")
    argus = score_pick(state, "red", "argus", data)
    assert argus.factors["untested"] == -6 and argus.evidence[-1] == {"type": "untested", "seen": 0, "games": data.pro_games}
    assert argus.score == round(sum(argus.factors.values()), 2)
    assert "argus" not in [s.slug for s in suggest(state, data, 20)]
    assert "untested" not in score_pick(state, "red", "khufra", data).factors   # 4 season appearances: proven
    ranked = DraftState("ranked", state.choices)
    assert "untested" not in score_pick(ranked, "red", "argus", load_game_data()).factors


def test_stack_uses_nothing_from_before_the_reset():
    from scraper.liquipedia import SEASON_FROM
    from scraper.paths import SEASON_RATES
    rates = json.loads(SEASON_RATES.read_text(encoding="utf-8"))
    assert rates["from"] >= SEASON_FROM
    data, mpl = load_game_data("season"), load_game_data()
    assert {s: h.win_rate for s, h in data.heroes.items()} == rates["win_rates"]
    assert not data.beats and mpl.beats                      # mlbbhub doesn't say which days its edges cover
    assert all(h.peak_phase is None and h.weak_phase is None for h in data.heroes.values())
    assert data.seen_games == data.pro_games < mpl.seen_games
    old = {"counters", "countered", "exposure", "threat"}
    assert not any(old & s.factors.keys() for s in suggest(_stack_picks(data, "guinevere"), data, 20))


def test_no_lane_conflicts_are_suggested():
    for fid, fmt in FORMATS.items():
        data = load_game_data(fmt.pro_data)
        state = new_draft(fid)
        while (step := current_step(state)) is not None:
            top = suggest(state, data, 15)
            if step.action == "pick":
                assert all(s.factors["lane"] > 0 for s in top)
            state = apply(state, top[0].slug, data)


def test_fills_lane_names_only_the_open_lanes():
    data = load_game_data("season")
    state = _stack_picks(data, "aulus", "freya", "sora")          # blue has a jungler
    lukas = score_pick(state, "blue", "lukas", data)              # EXP/Jungle
    assert [e["lanes"] for e in lukas.evidence if e["type"] == "fills_lane"] == [["EXP"]]


def test_a_forced_off_lane_pick_counts_in_that_lane():
    """Aulus + Fanny drafted anyway: Aulus must be EXP, so EXP isn't open any more."""
    data = load_game_data("season")
    assert team_lanes(["aulus"], data) == [("Jungle",)]
    assert team_lanes(["aulus", "fanny"], data) == [("Jungle", "EXP"), ("Jungle",)]
    state = _stack_picks(data, "aulus", "freya", "sora", "fanny")
    assert score_pick(state, "blue", "masha", data).factors["lane"] < 0


def test_stack_learns_from_games_after_the_season_reset():
    """The 5-stack experiment: its own pro games, a lower duo minimum, and evidence that says so."""
    stack = FORMATS["ranked_stack"]
    assert (stack.pro_data, FORMATS["mpl"].pro_data, FORMATS["ranked"].pro_data) == ("season", "mpl_pro_lanes", "mpl")
    season, mpl = load_game_data(stack.pro_data), load_game_data()
    assert 0 < season.pro_games < mpl.pro_games
    assert season.heroes.keys() == mpl.heroes.keys()
    meta = [e for e in suggest(new_draft("ranked_stack"), season, 1)[0].evidence if e["type"] == "meta"][0]
    assert (meta["source"], meta["pro_games"]) == (season.pro_label, season.pro_games)
    five = _duo_data(5, 4)
    state = DraftState("ranked_stack", ("a",) * 10 + ("gold", "killer", "roam"))
    assert score_pick(state, "blue", "target", five).factors["synergy"] == 2.25  # 0.15 x 0.5 x 30
    assert "synergy" not in score_pick(_blue_has_gold(), "blue", "target", five).factors
