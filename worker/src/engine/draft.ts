/**
 * Draft state = which format + the hero chosen at each step so far (port of draft.py).
 * Everything else (whose turn, each team's picks and bans) is derived from that list.
 */
import type { GameData } from './data'
import { FORMATS, type Action, type DraftFormat, type Side, type Step } from './formats'

export class DraftError extends Error {}

/** Placeholder for a ban nobody made. Only ever fills a ban step; never a hero. */
export const SKIP = 'skip'

export interface DraftState {
  formatId: string
  choices: string[] // treat as read-only: apply() returns a new state
}

export const formatOf = (s: DraftState): DraftFormat => FORMATS[s.formatId]
export const isDone = (s: DraftState) => s.choices.length >= formatOf(s).steps.length
export const taken = (s: DraftState) => new Set(s.choices.filter((c) => c !== SKIP))

/** e.g. heroes(s, "blue", "pick") -> blue's picks so far, in order. */
export function heroes(s: DraftState, side: Side, action: Action): string[] {
  const steps = formatOf(s).steps
  return s.choices.filter((hero, i) => steps[i].side === side && steps[i].action === action && hero !== SKIP)
}

/** How many more picks/bans `side` makes after the current step. */
export function remaining(s: DraftState, side: Side, action: Action): number {
  return formatOf(s).steps.slice(s.choices.length + 1).filter((x) => x.side === side && x.action === action).length
}

export function newDraft(formatId: string): DraftState {
  if (!Object.hasOwn(FORMATS, formatId)) {
    throw new DraftError(`unknown format '${formatId}'; known: [${Object.keys(FORMATS).sort().map((k) => `'${k}'`).join(', ')}]`)
  }
  return { formatId, choices: [] }
}

export const currentStep = (s: DraftState): Step | null => (isDone(s) ? null : formatOf(s).steps[s.choices.length])

/** Make the current step's pick/ban. Throws DraftError if it isn't legal. */
export function apply(s: DraftState, hero: string, data: GameData): DraftState {
  if (isDone(s)) throw new DraftError('draft is already complete')
  if (hero === SKIP) {
    if (currentStep(s)!.action !== 'ban') throw new DraftError('only a ban can be skipped')
    return { formatId: s.formatId, choices: [...s.choices, SKIP] }
  }
  if (!data.heroes.has(hero)) throw new DraftError(`unknown hero '${hero}'`)
  if (taken(s).has(hero)) throw new DraftError(`${hero} is already picked or banned`)
  return { formatId: s.formatId, choices: [...s.choices, hero] }
}

export const other = (side: Side): Side => (side === 'blue' ? 'red' : 'blue')
