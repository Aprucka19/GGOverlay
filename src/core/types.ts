/** one: a chosen player drinks. all: everyone. others: everyone except the chosen player. pace: everyone catches up to a shared target. */
export type RuleType = 'one' | 'all' | 'others' | 'pace'

export interface Rule {
  id: string
  type: RuleType
  /** What happens in the game, e.g. "Someone gets team-killed". */
  trigger: string
  /** Announcement shown when fired. {player} and {drink} are filled in. */
  message: string
  sips: number
}

import type { GameOptions, Round } from './rounds'

export interface Ruleset {
  format: 'ggoverlay/ruleset'
  version: 2
  name: string
  author: string
  description: string
  /** Every `minutes`, anyone behind `sips` x (times elapsed) catches up. */
  pace: { minutes: number; sips: number } | null
  rules: Rule[]
}

export interface Player {
  id: string
  name: string
  /** Multiplier on every penalty, e.g. 0.5 for a lightweight. */
  modifier: number
  sips: number
  /** Pace counters at the moment of joining, so latecomers are not made to catch up. */
  joinedPaceHits: number
  joinedCounters: Record<string, number>
}

export interface GameEvent {
  seq: number
  at: number
  message: string
  /** Sips each player takes, by player id. */
  sips: Record<string, number>
  kind: 'rule' | 'finish' | 'pace' | 'info'
  undone?: boolean
}

export interface GameState {
  ruleset: Ruleset
  players: Player[]
  startedAt: number
  paceHits: number
  counters: Record<string, number>
  cooldowns: Record<string, number>
  /** Drinks still being drunk; missing from hosts before 2.2. */
  rounds?: Round[]
  options?: GameOptions
  log: GameEvent[]
  seq: number
}

export type Action =
  | { type: 'profile'; name: string; modifier: number }
  | { type: 'trigger'; ruleId: string; targetId?: string }
  | { type: 'finish' }
  /** The sender has drunk what they owed. */
  | { type: 'done' }
  | { type: 'options'; options: GameOptions }
  | { type: 'undo'; seq: number }
  | { type: 'remove'; playerId: string }
  | { type: 'ruleset'; ruleset: Ruleset }
  | { type: 'reset' }
