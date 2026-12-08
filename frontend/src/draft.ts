// Pure helpers about a draft: everything is derived from the format's steps
// plus the list of hero slugs chosen so far (same idea as backend/engine/draft.py).
import type { Action, DraftFormat, Side, Step } from './api'

/** Stands in for a ban nobody made (same value as SKIP in backend/engine/draft.py). */
export const SKIP = 'skip'

export function heroesFor(format: DraftFormat, choices: string[], side: Side, action: Action): string[] {
  return format.steps
    .slice(0, choices.length)
    .flatMap((s, i) => (s.side === side && s.action === action ? [choices[i]] : []))
}

export function slotCount(format: DraftFormat, side: Side, action: Action): number {
  return format.steps.filter((s) => s.side === side && s.action === action).length
}

export interface Phase {
  label: string
  start: number // index of first step
  steps: Step[]
}

/** Group consecutive steps with the same action into phases, with a label like "PICK · 1-2-2-1". */
export function phases(format: DraftFormat): Phase[] {
  const out: Phase[] = []
  format.steps.forEach((s, i) => {
    const last = out[out.length - 1]
    if (last && last.steps[0].action === s.action) last.steps.push(s)
    else out.push({ label: '', start: i, steps: [s] })
  })
  for (const p of out) {
    const perSide = p.steps.filter((s) => s.side === p.steps[0].side).length
    if (p.steps[0].action === 'ban') {
      p.label = p.steps[0].simultaneous ? `BLIND BANS · ${perSide} EACH` : `BAN · ${perSide} EACH`
    } else {
      // Run lengths of same-side picks: b r r b b r -> 1-2-2-1
      const runs: number[] = []
      p.steps.forEach((s, i) => {
        if (i > 0 && s.side === p.steps[i - 1].side) runs[runs.length - 1]++
        else runs.push(1)
      })
      p.label = `PICK · ${runs.join('-')}`
    }
  }
  return out
}

/** How many of this side's picks in a row happen starting at the current step ("1 of 2"). */
export function pickRun(format: DraftFormat, index: number): { nth: number; of: number } {
  const step = format.steps[index]
  let start = index
  while (start > 0 && sameTurn(format.steps[start - 1], step)) start--
  let end = index
  while (end + 1 < format.steps.length && sameTurn(format.steps[end + 1], step)) end++
  return { nth: index - start + 1, of: end - start + 1 }
}

/** Index of the first step after the ban phase that `index` is in (where "skip all bans" lands). */
export function banPhaseEnd(format: DraftFormat, index: number): number {
  let end = index
  while (end < format.steps.length && format.steps[end].action === 'ban') end++
  return end
}

const sameTurn = (a: Step, b: Step) => a.side === b.side && a.action === b.action
