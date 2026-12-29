/**
 * one: a chosen player drinks. all: everyone. others: everyone except the chosen player. pace: everyone
 * catches up to a shared target. meeting: nobody drinks yet, the team votes on it.
 */
export type RuleType = 'one' | 'all' | 'others' | 'pace' | 'meeting'

export interface Rule {
  id: string
  type: RuleType
  /** What happens in the game, e.g. "Someone gets team-killed". */
  trigger: string
  /** Announcement shown when fired. {player} and {drink} are filled in. */
  message: string
  sips: number
  /** In an automatic ruleset, the game event that fires this rule. Absent: reported by hand. */
  event?: string
}

import type { Jam } from './jam'
import type { Meeting } from './meetings'
import type { GameOptions, Round } from './rounds'

export interface Ruleset {
  format: 'ggoverlay/ruleset'
  version: 2
  name: string
  author: string
  description: string
  /** The game this ruleset is wired to (see integrations.ts). Absent: a manual ruleset. */
  game?: string
  /** Every `minutes`, anyone behind `sips` x (times elapsed) catches up. */
  /** `glass`: everyone must also have finished whatever glass they are on, and shows it empty. */
  pace: { minutes: number; sips: number; glass?: boolean } | null
  rules: Rule[]
}

/** How a player's computer is hooked up to their game, so the table can see who is set up. */
export interface Link {
  game: string
  /** waiting: set up, but the game is not running. */
  state: 'waiting' | 'connected' | 'problem'
  /** HP is also read from the game window. */
  screen: boolean
  /** Also reports the teammate's events. */
  mates: boolean
  /** What they are called in the game, where its events name people. */
  name?: string
  note?: string
}

export interface Player {
  id: string
  name: string
  /** Multiplier on every penalty, e.g. 0.5 for a lightweight. */
  modifier: number
  /** Set while the host has fixed their strength: what they chose themselves, for when it is released. */
  own?: number
  sips: number
  /** Pace counters at the moment of joining, so latecomers are not made to catch up. */
  joinedPaceHits: number
  joinedCounters: Record<string, number>
  /** Absent until they connect a game. */
  link?: Link
  /** Their Drink cameras setting, to tell the others why there is no picture. Absent from older versions. */
  camera?: CameraMode
}

export type CameraMode = 'off' | 'watch' | 'share'

export interface GameEvent {
  seq: number
  at: number
  message: string
  /** Sips each player takes, by player id. */
  sips: Record<string, number>
  /** 'meeting': one was called. The meeting itself is on screen, so it is not announced as well. */
  kind: 'rule' | 'finish' | 'pace' | 'info' | 'meeting' | 'resume' | 'glass'
  /** For 'rule': what set it off, or the type of a rule called by hand. Picks the drawing beside it. */
  why?: string
  /** For 'resume': who is drinking after all, and what the drink was for. */
  by?: string
  reason?: string
  /** For 'glass': all each player still has to drink, with what they already owed. */
  left?: Record<string, number>
  undone?: boolean
  /** Fired by a detector rather than reported by a person. */
  auto?: boolean
}

export interface GameState {
  ruleset: Ruleset
  players: Player[]
  startedAt: number
  /** When the team stopped the clock. `startedAt` moves on by as much when it starts again. */
  pausedAt?: number
  paceHits: number
  /** Everyone's total at the last glass check, and its place in the log; the next one counts from there. */
  glasses?: { seq: number; sips: Record<string, number> }
  counters: Record<string, number>
  cooldowns: Record<string, number>
  /** Detections already counted, by rule, target and place; missing before auto-detect. */
  seen?: Record<string, number>
  /** Moments that only count the first time in a game, such as an achievement. */
  firsts?: string[]
  /** The team meeting in progress. */
  meeting?: Meeting
  /** Drinks still being drunk; missing from hosts before 2.2. */
  rounds?: Round[]
  /** The Spotify Jam shared with the room. */
  jam?: Jam
  options?: GameOptions
  log: GameEvent[]
  seq: number
}

export type Action =
  | { type: 'profile'; name: string; modifier: number }
  /** `key` marks a detection, naming the moment so several machines can report it. */
  | { type: 'trigger'; ruleId: string; targetId?: string; key?: string }
  | { type: 'link'; link: Link | null }
  | { type: 'camera'; mode: CameraMode }
  /** Start a meeting without a rule, change what it is about, vote in it, or end it. */
  | { type: 'meet' }
  /** Ask the team to stop the clock, or to start it again if it is stopped. */
  | { type: 'pause' }
  | { type: 'propose'; about: string; sips?: number; by?: number }
  | { type: 'vote'; yes: boolean; id: number; about?: string; sips?: number }
  | { type: 'adjourn' }
  | { type: 'finish' }
  /** The sender has drunk what they owed. */
  | { type: 'done'; seq?: number }
  | { type: 'wait'; seq: number }
  /** The sender drinks one they had set aside. */
  | { type: 'resume'; seq: number }
  | { type: 'options'; options: GameOptions }
  | { type: 'undo'; seq: number }
  | { type: 'remove'; playerId: string }
  /** Host only: fixes a player's strength, or with null gives them back their own choice. */
  | { type: 'strength'; playerId: string; modifier: number | null }
  | { type: 'ruleset'; ruleset: Ruleset }
  | { type: 'reset' }
  /** Share a Spotify Jam link with the room, or null to stop sharing it. */
  | { type: 'jam'; url: string | null }
