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
  description: string
  steps: Step[]
  pro_weight: number // multiplier on MPL presence; pro data is all MPL
}

type RawFormat = { name: string; description?: string; pro_weight?: number; steps: { side: string; action: string; simultaneous?: boolean }[] }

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
    out[id] = { id, name: f.name, description: f.description ?? '', steps, pro_weight: f.pro_weight ?? 1.0 }
  }
  return out
}

export const FORMATS: Record<string, DraftFormat> = load()
