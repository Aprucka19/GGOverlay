import type { Action, GameState } from '../core/types'
import { GAMES, ruleFor, type Detection } from './games'

/** The action a detection stands for, or null when this game has no rule or nobody to give it to. */
export function toAction(found: Detection, state: GameState, meId: string): Action | null {
  const game = GAMES.find((g) => g.id === found.game)
  const rule = game && ruleFor(game, found.type, state.ruleset)
  if (!rule) return null
  const key = `${found.game}:${found.at}`
  if (rule.type === 'all') return { type: 'trigger', ruleId: rule.id, key }
  if (found.who === 'all') return null
  // "The teammate" only means someone in particular at a table of two.
  const others = state.players.filter((p) => p.id !== meId)
  const targetId = found.who === 'me' ? meId : others.length === 1 ? others[0].id : undefined
  return targetId ? { type: 'trigger', ruleId: rule.id, targetId, key } : null
}
