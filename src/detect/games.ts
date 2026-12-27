import type { Rule, Ruleset } from '../core/types'

/** What a detector saw. `who` is relative to this machine's player. */
export interface Detection {
  game: string
  type: string
  who: 'me' | 'mate' | 'all'
  /** Where in the game it happened; the same on every player's machine. */
  at: string
}

export interface Binding {
  event: string
  /** Rule to fire, used when its trigger still reads like `like`; otherwise the first that does. */
  ruleId: string
  like: RegExp
}

export interface GameDefinition {
  id: string
  name: string
  bindings: Binding[]
}

const sts2: GameDefinition = {
  id: 'sts2',
  name: 'Slay the Spire 2',
  bindings: [
    { event: 'death', ruleId: 'r0', like: /\bdies\b/i },
    { event: 'big-hit', ruleId: 'r1', like: /\b20\+? ?HP\b/i },
    { event: 'flawless', ruleId: 'r2', like: /without losing HP/i },
    { event: 'potion', ruleId: 'r3', like: /potion/i },
    { event: 'rest-heal', ruleId: 'r4', like: /heals? at a campfire|rests? at/i },
    { event: 'rps-loss', ruleId: 'r5', like: /rock.?paper.?scissors/i },
    { event: 'outvoted', ruleId: 'r6', like: /vote/i },
    { event: 'curse', ruleId: 'r7', like: /curse/i },
    { event: 'elite-down', ruleId: 'r8', like: /elite/i },
    { event: 'boss-down', ruleId: 'r9', like: /boss/i },
    { event: 'run-end', ruleId: 'r10', like: /run ends|run is over/i },
  ],
}

export const GAMES: GameDefinition[] = [sts2]

export function ruleFor(game: GameDefinition, event: string, ruleset: Ruleset): Rule | undefined {
  const binding = game.bindings.find((b) => b.event === event)
  if (!binding) return undefined
  const matches = ruleset.rules.filter((r) => r.type !== 'pace' && binding.like.test(r.trigger))
  return matches.find((r) => r.id === binding.ruleId) ?? matches[0]
}
