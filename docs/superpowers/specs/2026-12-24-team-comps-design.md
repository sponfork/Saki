# Team comps: draft a plan, not five good heroes

Status: approved by the owner and built. Date: 2026-12-24.

## Why

The engine adds up hero-vs-hero counters. It never asks whether five heroes work as one team, or whether
that team beats the enemy's way of playing. The owner's goal: a draft that counters the enemy's playstyle
**and** fits together.

Source of the rules: Lav, "How MPL Teams Build the Perfect Draft" (https://www.youtube.com/watch?v=8I8pkqUY1kY,
December 2025). We use its rules. Its hero examples are a year old, so we don't copy its tier list.

## Goals

- Read each side's comp (Engage, Poke, Split, Catch, Protect) from its picks.
- Suggest picks that complete our comp and beat theirs, with a reason for each point.
- Say what our draft is missing.

Non-goals: named combos (Alice + Ruby), player comfort, item builds, searching future turns.

It would be a failure if the tool sounded sure about a comp after one pick, or if wrong tags were hard to fix.

## The rules

| Comp | Big advantage over | Slight advantage over | Needs |
|---|---|---|---|
| Engage | Split | Poke | initiator, long_cc, aoe, burst |
| Poke | Protect | Catch | range, spam, mobile, early |
| Split | Poke | Protect | mobile, duelist, flanker, objective |
| Catch | Engage | Split | long_cc, burst, mobile |
| Protect | Catch | Engage | scaling, peel, frontline |

Big = 2, slight = 1, and the reverse is negative. The same comp on both sides = 0.

### Tags (14)

`initiator` starts fights · `long_cc` holds a target long enough to kill it · `aoe` hits a whole team ·
`burst` kills quickly · `range` hits from far away · `spam` short cooldowns · `mobile` gets in and out, hard
to catch · `early` strong in the first minutes · `duelist` wins 1v1 · `flanker` reaches the backline ·
`objective` takes or contests turtle, lord and turrets · `scaling` late-game carry · `peel` protects an ally ·
`frontline` hard to kill.

They live in `data/hero_tags.json`, by slug: `{"tags": [...], "checked": false}`. `checked` becomes true once
the owner has confirmed the hero. Claude drafts all 133 from public skill descriptions, never from the name
or role alone. Heroes too new to know well get looked up; any still unclear are listed for the owner.

### Reading a comp

1. **Hero fit** (0 to 1): the share of a comp's needs that the hero has. The first need counts twice.
2. **Comp shares**: the team's average hero fit per comp, divided by a typical hero's, cubed, adding up to 100%.
3. **Gain**: what one more hero adds: how much better than a typical hero it fits, plus the missing needs it covers.

Changed while building: the first version (plain team fit) read almost every team as Catch, because
burst and mobile are common tags. Dividing by a typical hero fixed that. These choices were made by
checking that obvious comps are recognised, never by looking at who won.

Flexible heroes spread the shares, so an early draft reads as "open". The UI names a comp only from the
second pick, and only when it clearly leads. That is Lav's advice: hide the plan early, commit later.

### New scoring factors

- `plan` (pick): how much the hero improves our best comp's team fit. It counts for little on our first
  pick and fully from the third.
- `wheel` (pick): how much the hero moves us towards comps that beat the enemy's. It uses the shares of both
  sides, so it is near zero while the enemy is unreadable and grows as they commit. This is what produces a
  pivot.
- `flex` (pick): small bonus for fitting several comps, on our first two picks only.
- `enemy_plan` (ban): how much the hero would improve the enemy's best comp.

Factors still add up to the score, and each has evidence (comp, tags added, enemy comp). Counters, lane, meta
and pro duos stay. Starting weights go in `WEIGHTS`, sized so a full `plan` or `wheel` swing is worth about
as much as filling a lane (3 points). `formats.json` gets a `comp_weight`: 1.0 for Tournament and 5-stack,
0.5 for Ranked, where strangers coordinate less.

## What you see on the draft board

In the Draft Matchup panel:

    BLUE   Catch 46%   missing: burst          RED   Engage 52%
    Catch has a big advantage over Engage

In "Why these picks":

    +2.1 Plan    adds burst to our Catch comp
    +1.8 Wheel   Catch beats their Engage

The hero dock shows a hero's tags, so a wrong one is easy to spot.

**Fixing a wrong tag:** the owner says it in plain words ("X isn't an initiator"), Claude edits that hero in
`hero_tags.json`, marks it checked and re-runs the tests.

## Approaches considered

1. **Rate each hero 0-3 per comp.** Quickest, but can't say why a hero fits or what is missing.
2. **Tag what heroes do and derive the comp.** More work up front, but explains itself. **Picked by the owner.**
3. **Learn comps from pro games.** No tagging, but 557 games is too few for 133 heroes, and it can't explain.

The owner will correct tags while using the engine, rather than reviewing all 133 first.

## Checking it

- Unit tests: the wheel, a clear example of each comp, a pivot case, factors adding up to the score. A data
  test: every hero has tags, and only known ones.
- Python and TypeScript engines change together; the parity test compares every number.
- `scripts/backtest.py` gets a wheel row: does the side with the comp advantage win more?
  We don't tune weights on the same games. If there is no signal, the UI calls it coaching advice.
  If it points clearly the wrong way, we stop and talk before going live.

## Order of work (one commit each)

1. Tags file and its test.
2. Comp reading in Python, with tests and the backtest row.
3. New scoring factors in Python.
4. TypeScript port and parity.
5. Draft board: comps, missing pieces, tags, new factor labels.
6. Saki's fact sheet, so ASK SAKI can explain comps. Update PROJECT_OVERVIEW.md and CLAUDE.md, credit Lav.

Pushing and deploying wait for the owner's yes.

## Left to the builder

Exact starting weights, how clearly a comp must lead before it's named, and the layout within the existing look.
