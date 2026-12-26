// Draft formats come from the same JSON file the Python engine uses: one source of truth.
import raw from '../../../backend/engine/formats.json'

export type Side = 'blue' | 'red'
export type Action = 'ban' | 'pick'

export interface Step {
  side: Side
  action: Action
  simultaneous: boolean // ranked bans: chosen blind, revealed together
}

export interface DraftFormat {
  id: string
  name: string
  short: string // button label in the UI, e.g. "TOURNAMENT"
  description: string
  steps: Step[]
  pro_weight: number // multiplier on MPL presence; pro data is all MPL
  enemy_pro_weight: number // enemy side's weight when the sides draft differently; defaults to pro_weight
  synergy_weight: number // multiplier on MPL duo synergy for picks; defaults to pro_weight
  min_synergy_games: number // a pro duo needs this many games together to count
  comp_weight: number // multiplier on the team comp factors (comps.ts)
  untested_weight: number // penalty for picking a hero pros don't use; 0 = off
  enemy_untested_weight: number // same for bans; defaults to untested_weight
  untested_below: number // picks + bans from which a hero counts as tested
  pro_data: string // which pro games to learn from: "mpl", "mpl_pro_lanes" (heroes only in the lanes pros play) or "season" (since the last season reset)
  test: boolean // test mode: shown apart from the main formats, not counted on the homepage
}

type RawFormat = { name: string; short?: string; description?: string; pro_weight?: number; enemy_pro_weight?: number; synergy_weight?: number; min_synergy_games?: number; comp_weight?: number; untested_weight?: number; enemy_untested_weight?: number; untested_below?: number; pro_data?: string; test?: boolean; steps: { side: string; action: string; simultaneous?: boolean }[] }

function load(): Record<string, DraftFormat> {
  const out: Record<string, DraftFormat> = {}
  for (const [id, f] of Object.entries(raw as Record<string, RawFormat>)) {
    const steps = f.steps.map((s) => {
      if ((s.side !== 'blue' && s.side !== 'red') || (s.action !== 'ban' && s.action !== 'pick')) {
        throw new Error(`format ${id}: bad step ${JSON.stringify(s)}`)
      }
      return { side: s.side, action: s.action, simultaneous: s.simultaneous ?? false } as Step
    })
    for (const side of ['blue', 'red']) {
      if (steps.filter((s) => s.side === side && s.action === 'pick').length !== 5) {
        throw new Error(`format ${id}: ${side} must pick exactly 5 heroes`)
      }
    }
    if (!f.short) throw new Error(`format ${id}: needs a short label for the UI`)
    const pro_weight = f.pro_weight ?? 1.0
    out[id] = { id, name: f.name, short: f.short, description: f.description ?? '', steps, pro_weight, enemy_pro_weight: f.enemy_pro_weight ?? pro_weight, synergy_weight: f.synergy_weight ?? pro_weight, min_synergy_games: f.min_synergy_games ?? 10, comp_weight: f.comp_weight ?? 1.0, untested_weight: f.untested_weight ?? 0, enemy_untested_weight: f.enemy_untested_weight ?? f.untested_weight ?? 0, untested_below: f.untested_below ?? 10, pro_data: f.pro_data ?? 'mpl', test: f.test ?? false }
  }
  return out
}

export const FORMATS: Record<string, DraftFormat> = load()
