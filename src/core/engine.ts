import type { Action, GameEvent, GameState, Link, Player, Rule, Ruleset } from './types'
import { describeSips, fillMessage } from './format'
import { eventOf } from './integrations'
import { jamLink } from './jam'
import { MEETING_MAX_MS, MEETING_SIPS, verdict, type Meeting } from './meetings'
import { cleanName, sanitizeRuleset } from './rulesets'
import { deferDrinking, expireRounds, finishDrinking, openRound, removeDrinker, sanitizeOptions } from './rounds'

export const SIPS_PER_DRINK = 20
export const COOLDOWN_MS = 10_000
const LOG_LIMIT = 30
const FIRSTS_LIMIT = 300
/** How long a detected moment is remembered, so another machine's report of it is ignored. */
const SEEN_MS = 5 * 60_000

export function newGame(ruleset: Ruleset, now: number): GameState {
  return { ruleset, players: [], startedAt: now, paceHits: 0, counters: {}, cooldowns: {}, log: [], seq: 0 }
}

export const clampModifier = (m: unknown) => {
  const n = Number(m)
  return Number.isFinite(n) ? Math.min(3, Math.max(0.1, n)) : 1
}

/** Adds the player, or updates name and handicap if already present. Returns the same object when nothing changed. */
export function upsertPlayer(state: GameState, id: string, name: string, modifier: number): GameState {
  const next = { name: cleanName(name), modifier: clampModifier(modifier) }
  const existing = state.players.find((p) => p.id === id)
  if (existing) {
    if (existing.name === next.name && existing.modifier === next.modifier) return state
    return { ...state, players: state.players.map((p) => (p.id === id ? { ...p, ...next } : p)) }
  }
  const player: Player = {
    id,
    ...next,
    sips: 0,
    joinedPaceHits: state.paceHits,
    joinedCounters: { ...state.counters },
  }
  return { ...state, players: [...state.players, player] }
}

function record(state: GameState, now: number, event: Omit<GameEvent, 'seq' | 'at'>): GameState {
  const seq = state.seq + 1
  const players = state.players.map((p) => (event.sips[p.id] ? { ...p, sips: p.sips + event.sips[p.id] } : p))
  const drinks = event.kind === 'rule' || event.kind === 'pace'
  const rounds = drinks ? openRound(state.rounds ?? [], seq, now, event.sips, state.options) : state.rounds
  return { ...state, seq, players, rounds, log: [...state.log, { ...event, seq, at: now }].slice(-LOG_LIMIT) }
}

const scaled = (sips: number, p: Player) => Math.max(1, Math.round(sips * p.modifier))

/** Everyone behind their target catches up. `owed` gives each player's total target so far. */
function catchUp(state: GameState, now: number, label: string, template: string, owed: (p: Player) => number): GameState {
  const sips: Record<string, number> = {}
  for (const p of state.players) {
    const missing = Math.ceil(owed(p) - p.sips - 1e-9)
    if (missing > 0) sips[p.id] = missing
  }
  const behind = state.players.filter((p) => sips[p.id])
  if (!behind.length) return record(state, now, { kind: 'info', message: `${label}: everyone is on pace.`, sips })
  const message = behind.map((p) => fillMessage(template, p.name, describeSips(sips[p.id]))).join(' ')
  return record(state, now, { kind: 'pace', message, sips })
}

function fire(state: GameState, rule: Rule, targetId: string | undefined, now: number, detected?: string): GameState {
  const needsTarget = rule.type === 'one' || rule.type === 'others' || rule.type === 'meeting'
  const target = state.players.find((p) => p.id === targetId)
  if (needsTarget && !target) return state

  // Kept for the whole game: the second player to an achievement is not the first.
  const first = detected && eventOf(state.ruleset.game, rule.event)?.once ? `${rule.id}:${detected}` : ''
  if (first && state.firsts?.includes(first)) return state
  if (first) state = { ...state, firsts: [...(state.firsts ?? []), first].slice(-FIRSTS_LIMIT) }

  // Several people tend to report the same moment at once; only count it once.
  const key = `${rule.id}:${needsTarget ? targetId : ''}`
  const recent = now - (state.cooldowns[key] ?? -Infinity) < COOLDOWN_MS
  // A detection names its moment, so two potions in a row both count. It still gives way to a
  // person who reported it just before.
  const moment = detected && `${key}:${detected}`
  const seen = Object.fromEntries(Object.entries(state.seen ?? {}).filter(([, at]) => now - at < SEEN_MS))
  if (moment ? seen[moment] !== undefined || (recent && !seen[key]) : recent) return state
  if (moment) seen[moment] = seen[key] = now
  else delete seen[key]
  const cooled = { ...state, seen, cooldowns: { ...state.cooldowns, [key]: now } }

  if (rule.type === 'meeting') {
    const reason = fillMessage(rule.message, target!.name, describeSips(rule.sips))
    // One meeting at a time; the next matter can be raised in it.
    if (cooled.meeting) return state
    return convene(cooled, now, { reason, about: targetId, sips: rule.sips, unanimous: !!rule.unanimous })
  }

  if (rule.type === 'pace') {
    const counters = { ...cooled.counters, [rule.id]: (cooled.counters[rule.id] ?? 0) + 1 }
    return catchUp({ ...cooled, counters }, now, rule.trigger, rule.message, (p) =>
      (counters[rule.id] - (p.joinedCounters[rule.id] ?? 0)) * rule.sips * p.modifier,
    )
  }

  const drinkers =
    rule.type === 'one' ? [target!] : rule.type === 'others' ? cooled.players.filter((p) => p.id !== targetId) : cooled.players
  const sips: Record<string, number> = {}
  for (const p of drinkers) sips[p.id] = scaled(rule.sips, p)
  // {drink} shows the base amount for group rules; each screen also shows that player's own share.
  const amount = rule.type === 'one' ? sips[target!.id] : rule.sips
  const message = fillMessage(rule.message, target?.name ?? 'Everyone', describeSips(amount))
  return record(cooled, now, { kind: 'rule', message, sips, ...(detected && { auto: true }) })
}

function convene(state: GameState, now: number, meeting: Omit<Meeting, 'id' | 'votes' | 'startedAt'>): GameState {
  const next = record(state, now, { kind: 'info', message: `Team meeting! ${meeting.reason} Show your bottles.`, sips: {} })
  return { ...next, meeting: { ...meeting, id: next.seq, votes: {}, startedAt: now } }
}

/** Closes the meeting once its vote is decided. */
function settle(state: GameState, now: number, online: string[]): GameState {
  const meeting = state.meeting
  const guilty = meeting && verdict(meeting, online)
  const accused = state.players.find((p) => p.id === meeting?.about)
  if (!meeting || !accused || guilty === null) return state
  const closed = { ...state, meeting: undefined }
  if (!guilty) return record(closed, now, { kind: 'info', message: `The team let ${accused.name} off.`, sips: {} })
  const sips = scaled(meeting.sips, accused)
  return record(closed, now, { kind: 'rule', message: `The team has spoken: ${accused.name} drinks ${describeSips(sips)}.`, sips: { [accused.id]: sips } })
}

/** Another device sends this, so keep only what we know, at a sensible size. */
function cleanLink(link: Link | null): Link | undefined {
  if (!link || typeof link.game !== 'string' || !link.game) return undefined
  const state = link.state === 'connected' || link.state === 'problem' ? link.state : 'waiting'
  const note = typeof link.note === 'string' ? link.note.slice(0, 160) : ''
  const name = typeof link.name === 'string' ? link.name.slice(0, 32) : ''
  return { game: link.game.slice(0, 24), state, screen: !!link.screen, mates: !!link.mates, ...(name && { name }), ...(note && { note }) }
}

/** `actorId` is the player who asked for the action; `online` is who is here to vote. */
export function apply(state: GameState, actorId: string, action: Action, now: number, online: string[] = state.players.map((p) => p.id)): GameState {
  const here = online.filter((id) => state.players.some((p) => p.id === id))
  switch (action.type) {
    case 'profile':
      return upsertPlayer(state, actorId, action.name, action.modifier)
    case 'trigger': {
      const rule = state.ruleset.rules.find((r) => r.id === action.ruleId)
      const detected = typeof action.key === 'string' ? action.key.slice(0, 80) : undefined
      // A detection made against other rules (the set was just switched) must not fire a namesake.
      const stale = detected !== undefined && !(rule?.event && detected.startsWith(`${state.ruleset.game}:`))
      return rule && !stale ? fire(state, rule, action.targetId, now, detected) : state
    }
    case 'link': {
      const me = state.players.find((p) => p.id === actorId)
      const link = cleanLink(action.link)
      if (!me || JSON.stringify(me.link) === JSON.stringify(link)) return state
      return { ...state, players: state.players.map((p) => (p.id === actorId ? { ...p, link } : p)) }
    }
    case 'meet': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me || state.meeting) return state
      return convene(state, now, { reason: `${me.name} called it.`, sips: MEETING_SIPS, unanimous: false })
    }
    case 'propose': {
      const meeting = state.meeting
      if (!meeting || !state.players.some((p) => p.id === action.about)) return state
      const asked = Math.round(Number(action.sips))
      const sips = Number.isFinite(asked) ? Math.min(200, Math.max(1, asked)) : meeting.sips
      if (meeting.about === action.about && meeting.sips === sips) return state
      // A different question needs a fresh vote.
      return { ...state, meeting: { ...meeting, about: action.about, sips, votes: {} } }
    }
    case 'vote': {
      const meeting = state.meeting
      if (!meeting?.about || meeting.id !== action.id || actorId === meeting.about || !state.players.some((p) => p.id === actorId)) return state
      return settle({ ...state, meeting: { ...meeting, votes: { ...meeting.votes, [actorId]: !!action.yes } } }, now, here)
    }
    case 'adjourn':
      return state.meeting ? { ...state, meeting: undefined } : state
    case 'finish': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me) return state
      const sips = SIPS_PER_DRINK - (me.sips % SIPS_PER_DRINK)
      // The whole drink went, so nothing is left lined up.
      return record({ ...state, rounds: finishDrinking(state.rounds ?? [], [actorId]) }, now, {
        kind: 'finish',
        message: `${me.name} finished their drink (${describeSips(sips)}).`,
        sips: { [me.id]: sips },
      })
    }
    case 'options': {
      const options = sanitizeOptions(action.options)
      return { ...state, options, rounds: options.drinkCheck ? state.rounds : [] }
    }
    case 'done': {
      const rounds = finishDrinking(state.rounds ?? [], [actorId], action.seq)
      return rounds === (state.rounds ?? rounds) ? state : { ...state, rounds }
    }
    case 'wait': {
      const rounds = deferDrinking(state.rounds ?? [], actorId, action.seq)
      return rounds === (state.rounds ?? rounds) ? state : { ...state, rounds }
    }
    case 'undo': {
      const event = state.log.find((e) => e.seq === action.seq)
      if (!event || event.undone || !Object.keys(event.sips).length) return state
      return {
        ...state,
        cooldowns: {},
        rounds: state.rounds?.filter((r) => r.seq !== action.seq),
        players: state.players.map((p) => ({ ...p, sips: Math.max(0, p.sips - (event.sips[p.id] ?? 0)) })),
        log: state.log.map((e) => (e.seq === action.seq ? { ...e, undone: true } : e)),
      }
    }
    case 'remove':
      return { ...state, players: state.players.filter((p) => p.id !== action.playerId), meeting: state.meeting?.about === action.playerId ? undefined : state.meeting, rounds: removeDrinker(state.rounds ?? [], action.playerId) }
    case 'ruleset': {
      const ruleset = sanitizeRuleset(action.ruleset)
      const players = state.players.map((p) => ({ ...p, joinedPaceHits: 0, joinedCounters: {} }))
      const next = { ...state, ruleset, players, meeting: undefined, counters: {}, cooldowns: {}, paceHits: 0, startedAt: now }
      return record(next, now, { kind: 'info', message: `Now playing: ${ruleset.name}`, sips: {} })
    }
    case 'reset': {
      const players = state.players.map((p) => ({ ...p, sips: 0, joinedPaceHits: 0, joinedCounters: {} }))
      const next = { ...state, players, counters: {}, cooldowns: {}, paceHits: 0, startedAt: now, log: [], rounds: [], firsts: [], meeting: undefined }
      return record(next, now, { kind: 'info', message: 'New round. Counts reset.', sips: {} })
    }
    case 'jam': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me) return state
      if (action.url === null) return state.jam ? { ...state, jam: undefined } : state
      const url = jamLink(action.url)
      if (!url || state.jam?.url === url) return state
      // Logged so that everyone is told it is there to join.
      return record({ ...state, jam: { url, by: actorId } }, now, { kind: 'info', message: `${me.name} shared a Spotify Jam.`, sips: {} })
    }
    default:
      return state
  }
}

/** Fires the time-based pace check when another interval has passed. */
export function tick(state: GameState, now: number, online?: string[]): GameState {
  if (state.rounds?.length) {
    const rounds = expireRounds(state.rounds, now, online)
    if (rounds !== state.rounds) state = { ...state, rounds }
  }
  if (state.meeting && now - state.meeting.startedAt > MEETING_MAX_MS) state = { ...state, meeting: undefined }
  const pace = state.ruleset.pace
  if (!pace) return state
  const due = Math.floor((now - state.startedAt) / (pace.minutes * 60_000))
  if (due <= state.paceHits) return state
  return catchUp({ ...state, paceHits: due }, now, 'Pace check', '{player} drinks {drink} to keep pace.', (p) =>
    (due - p.joinedPaceHits) * pace.sips * p.modifier,
  )
}
