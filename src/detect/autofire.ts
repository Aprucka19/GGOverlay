import { eventOf, typesFor } from '../core/integrations'
import type { Action, GameState } from '../core/types'

/** What a detector saw. `who` is relative to this machine's player. */
export interface Detection {
  game: string
  type: string
  who: 'me' | 'mate' | 'all'
  /** Where in the game it happened; the same on every player's machine. */
  at: string
}

/** The rules a detection fires: none unless the set in play is automatic for that game. */
export function toActions(found: Detection, state: GameState, meId: string): Action[] {
  const { ruleset, players } = state
  const event = ruleset.game === found.game ? eventOf(found.game, found.type) : undefined
  if (!event) return []
  // "The teammate" only means someone in particular at a table of two.
  const others = players.filter((p) => p.id !== meId)
  const subject = found.who === 'me' ? meId : found.who === 'mate' && others.length === 1 ? others[0].id : ''
  if (!event.table && !subject) return []
  // Whose moment it was is part of its name, so two players' potions both count for "everyone drinks".
  const key = `${found.game}:${found.at}${event.table ? '' : `:${subject}`}`
  return ruleset.rules
    .filter((r) => r.event === found.type && r.type !== 'pace' && typesFor(event).includes(r.type))
    .map((r) => ({ type: 'trigger', ruleId: r.id, key, ...((r.type === 'one' || r.type === 'others') && { targetId: subject }) }))
}
