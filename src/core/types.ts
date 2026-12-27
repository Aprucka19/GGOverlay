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
  /** Fired by a detector rather than reported by a person. */
  auto?: boolean
}

export interface GameState {
  ruleset: Ruleset
  players: Player[]
  startedAt: number
  paceHits: number
  counters: Record<string, number>
  cooldowns: Record<string, number>
  /** Detections already counted, by rule, target and place; missing before auto-detect. */
  seen?: Record<string, number>
  log: GameEvent[]
  seq: number
}

export type Action =
  | { type: 'profile'; name: string; modifier: number }
  /** `key` marks a detection, naming the moment so several machines can report it. */
  | { type: 'trigger'; ruleId: string; targetId?: string; key?: string }
  | { type: 'finish' }
  | { type: 'undo'; seq: number }
  | { type: 'remove'; playerId: string }
  | { type: 'ruleset'; ruleset: Ruleset }
  | { type: 'reset' }
