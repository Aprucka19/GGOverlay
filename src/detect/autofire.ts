import { eventOf, typesFor } from '../core/integrations'
import type { Action, GameState, Player } from '../core/types'

/** What a detector saw. `who` is relative to this machine's player. */
export interface Detection {
  game: string
  type: string
  who: 'me' | 'mate' | 'all' | 'other'
  /** Where in the game it happened; the same on every player's machine. */
  at: string
  /** Who the game blames, by their name in the game. */
  by?: string
  /** Who it happened to, by their name in the game, where the game shows names. */
  player?: string
}

/**
 * Whether this computer also reports what only it can see about the other player: in co-op, the host's
 * save has both players' damage and curses. By itself once they have connected the same game; `asked` is
 * for a teammate who has not.
 */
export function coversMate(game: string, asked: boolean, players: Player[], meId: string) {
  const others = players.filter((p) => p.id !== meId)
  return others.length === 1 && (asked || others[0].link?.game === game)
}

/** The rules a detection fires: none unless the set in play is automatic for that game. `online` is whose GGOverlay is running. */
export function toActions(found: Detection, state: GameState, meId: string, online: string[] = state.players.map((p) => p.id)): Action[] {
  const { ruleset, players } = state
  let event = ruleset.game === found.game ? eventOf(found.game, found.type) : undefined
  const named = (id: string | undefined) => ruleset.rules.some((r) => r.event === id)
  // In a murder the murderer drinks, and their own computer reports it.
  if (found.by && named('murder') && players.some((p) => p.id !== meId && p.link?.name === found.by && p.link?.state === 'connected' && online.includes(p.id))) return []
  if (event?.otherwise && !named(event.id)) event = eventOf(found.game, event.otherwise)
  if (!event) return []
  // "The teammate" only means someone in particular at a table of two.
  const others = players.filter((p) => p.id !== meId)
  const same = (name?: string) => !!name && name.toLowerCase() === found.player?.toLowerCase()
  const byName = found.who === 'me' ? undefined : (others.find((p) => same(p.link?.name)) ?? others.find((p) => same(p.name)))
  // Where the game gave a name and it is nobody's, a teammate known by another name is someone else.
  const mate = found.who === 'mate' && others.length === 1 && !(found.player && others[0].link?.name)
  const subject = found.who === 'me' ? meId : (byName?.id ?? (mate ? others[0].id : ''))
  if (!event.table && !subject) return []
  // Whose moment it was is part of its name, so two players' potions both count for "everyone drinks".
  const key = `${found.game}:${found.at}${event.table || event.once ? '' : `:${subject}`}`
  return ruleset.rules
    .filter((r) => r.event === event.id && r.type !== 'pace' && typesFor(event).includes(r.type))
    .map((r) => ({ type: 'trigger', ruleId: r.id, key, ...((r.type === 'one' || r.type === 'others' || r.type === 'meeting') && { targetId: subject }) }))
}
