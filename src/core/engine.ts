import type { Action, GameEvent, GameState, Link, Player, Rule, Ruleset } from './types'
import { describeSips, describeStrength, fillMessage, names, played } from './format'
import { eventOf } from './integrations'
import { jamLink } from './jam'
import { MEETING_MAX_MS, MEETING_SIPS, verdict, voters, type Meeting } from './meetings'
import { cleanName, sanitizeRuleset } from './rulesets'
import { deferDrinking, doneDrinking, expireRounds, finishDrinking, openRound, removeDrinker, resumeDrinking, sanitizeOptions } from './rounds'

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
  if (existing?.own !== undefined) {
    // The host fixed it, so what they choose is only kept for later.
    if (existing.name === next.name && existing.own === next.modifier) return state
    return { ...state, players: state.players.map((p) => (p.id === id ? { ...p, name: next.name, own: next.modifier } : p)) }
  }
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
  const drinks = event.kind === 'rule' || event.kind === 'pace' || event.kind === 'glass'
  const rounds = drinks ? openRound(state.rounds ?? [], seq, now, event.sips, state.options) : state.rounds
  // Whatever is still owed keeps its entry, however long ago it was: that is where the amount is.
  const owed = new Set(rounds?.map((r) => r.seq))
  const log = [...state.log, { ...event, seq, at: now }].filter((e, i, all) => i >= all.length - LOG_LIMIT || owed.has(e.seq))
  return { ...state, seq, players, rounds, log }
}

/** A player's own name and strength. Changing strength during a game is allowed, but everyone hears of it. */
export function setProfile(state: GameState, id: string, name: string, modifier: number, now: number): GameState {
  const before = state.players.find((p) => p.id === id)
  const next = upsertPlayer(state, id, name, modifier)
  const after = next.players.find((p) => p.id === id)!
  if (!before || before.modifier === after.modifier) return next
  return record(next, now, { kind: 'info', message: `${after.name} set their drinking strength to ${describeStrength(after.modifier)}, from ${describeStrength(before.modifier)}.`, sips: {} })
}

const scaled = (sips: number, p: Player) => Math.max(1, Math.round(sips * p.modifier))

/** Everyone behind their target catches up. `owed` gives each player's total target so far. */
function catchUp(state: GameState, now: number, label: string, template: string | null, owed: (p: Player) => number): GameState {
  const sips: Record<string, number> = {}
  for (const p of state.players) {
    const missing = Math.ceil(owed(p) - p.sips - 1e-9)
    if (missing > 0) sips[p.id] = missing
  }
  const behind = state.players.filter((p) => sips[p.id])
  if (!behind.length) return record(state, now, { kind: 'info', message: `${label}: everyone is on pace.`, sips })
  const message = template === null ? `${names(behind)} ${behind.length === 1 ? 'is' : 'are'} behind the pace.` : behind.map((p) => fillMessage(template, p.name, describeSips(sips[p.id]))).join(' ')
  return record(state, now, { kind: 'pace', message, sips })
}

const totals = (state: GameState) => ({ seq: state.seq, sips: Object.fromEntries(state.players.map((p) => [p.id, p.sips])) })

/**
 * The timed check when it is about glasses: finish the one you are on, and at least what the pace
 * asks for since the last check. So sips count towards it, a drink that ran over into a new glass
 * finishes that too, and nobody drinks ahead. `due` gives how many glasses are asked for this time.
 */
function glassCheck(state: GameState, now: number, minutes: number, due: (p: Player) => number): GameState {
  const sips: Record<string, number> = {}
  const left: Record<string, number> = {}
  for (const p of state.players) {
    const before = Math.ceil((state.glasses?.sips[p.id] ?? 0) / SIPS_PER_DRINK)
    const glasses = Math.max(Math.ceil(p.sips / SIPS_PER_DRINK), before + due(p))
    const missing = glasses * SIPS_PER_DRINK - p.sips
    // Already counted, but not drunk yet.
    const pending = (state.rounds ?? [])
      .filter((r) => r.drinkers.includes(p.id) && !r.done.includes(p.id))
      .reduce((sum, r) => sum + (state.log.find((e) => e.seq === r.seq)?.sips[p.id] ?? 0), 0)
    if (missing + pending <= 0) continue
    sips[p.id] = missing
    left[p.id] = missing + pending
  }
  const next = Object.keys(sips).length
    ? record(state, now, { kind: 'glass', message: `${minutes} minutes are up.`, sips, left })
    : record(state, now, { kind: 'info', message: 'Glass check: every glass is empty.', sips })
  return { ...next, glasses: totals(next) }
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
    return convene(cooled, now, { reason, about: targetId, sips: rule.sips })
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
  return record(cooled, now, { kind: 'rule', why: rule.event ?? rule.type, message, sips, ...(detected && { auto: true }) })
}

function convene(state: GameState, now: number, meeting: Omit<Meeting, 'id' | 'votes' | 'startedAt'>): GameState {
  const next = record(state, now, { kind: 'meeting', message: `Team meeting! ${meeting.reason}${meeting.clock ? '' : ' Show your bottles.'}`, sips: {} })
  return { ...next, meeting: { ...meeting, id: next.seq, votes: {}, startedAt: now } }
}

/** Closes the meeting once its vote is decided. */
function settle(state: GameState, now: number, online: string[]): GameState {
  const meeting = state.meeting
  const guilty = meeting && verdict(meeting, online)
  if (meeting?.clock && guilty !== null) {
    const closed = { ...state, meeting: undefined }
    const say = (state: GameState, message: string) => record(state, now, { kind: 'info', message, sips: {} })
    if (!guilty) return say(closed, meeting.clock === 'pause' ? 'The team voted to play on.' : 'The team voted to stay on a break.')
    if (meeting.clock === 'pause') return say({ ...closed, pausedAt: now }, 'Time for a break. The clock is stopped.')
    return say({ ...closed, startedAt: state.startedAt + now - (state.pausedAt ?? now), pausedAt: undefined }, 'The break is over. The clock is running again.')
  }
  const accused = state.players.find((p) => p.id === meeting?.about)
  // One nay does not let them off: the team can change the punishment, or their minds, and go again.
  if (!meeting || !accused || !guilty) return state
  const closed = { ...state, meeting: undefined }
  const sips = scaled(meeting.sips, accused)
  return record(closed, now, { kind: 'rule', why: 'meeting', message: 'The team has spoken.', sips: { [accused.id]: sips } })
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
      return setProfile(state, actorId, action.name, action.modifier, now)
    case 'strength': {
      const p = state.players.find((p) => p.id === action.playerId)
      const actor = state.players.find((p) => p.id === actorId)
      if (!p || !actor || (action.modifier === null && p.own === undefined)) return state
      const own = p.own ?? p.modifier
      const modifier = action.modifier === null ? own : clampModifier(action.modifier)
      if (action.modifier !== null && p.own !== undefined && modifier === p.modifier) return state
      const next = { ...state, players: state.players.map((x) => (x === p ? { ...p, modifier, own: action.modifier === null ? undefined : own } : x)) }
      const message =
        action.modifier === null
          ? `${p.name} chooses their own drinking strength again: ${describeStrength(modifier)}.`
          : `${actor.name} set ${p.name}'s drinking strength to ${describeStrength(modifier)}, from ${describeStrength(p.modifier)}.`
      return record(next, now, { kind: 'info', message, sips: {} })
    }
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
    case 'camera': {
      const { mode } = action
      const me = state.players.find((p) => p.id === actorId)
      if (!me || me.camera === mode || !['off', 'watch', 'share'].includes(mode)) return state
      return { ...state, players: state.players.map((p) => (p.id === actorId ? { ...p, camera: mode } : p)) }
    }
    case 'meet': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me || state.meeting) return state
      return convene(state, now, { reason: `${me.name} called it.`, sips: MEETING_SIPS })
    }
    case 'pause': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me || state.meeting || !state.ruleset.pace) return state
      const called = convene(state, now, {
        reason: state.pausedAt === undefined ? `${me.name} wants a break.` : `${me.name} wants to play on.`,
        clock: state.pausedAt === undefined ? 'pause' : 'resume',
        sips: 0,
      })
      // Asking is a vote for it, which is enough when nobody else is here.
      return settle({ ...called, meeting: { ...called.meeting!, votes: { [actorId]: true } } }, now, here)
    }
    case 'propose': {
      const meeting = state.meeting
      if (!meeting || meeting.clock || !state.players.some((p) => p.id === action.about)) return state
      // The accused has no say in the punishment, or in who gets it.
      if (actorId === meeting.about) return state
      // `by` adds up, so that quick clicks sent before the answer arrives all count.
      const asked = Math.round(Number(action.by === undefined ? action.sips : meeting.sips + action.by))
      const sips = Number.isFinite(asked) ? Math.min(200, Math.max(1, asked)) : meeting.sips
      if (meeting.about === action.about && meeting.sips === sips) return state
      // A different question needs a fresh vote.
      return { ...state, meeting: { ...meeting, about: action.about, sips, votes: {} } }
    }
    case 'vote': {
      const meeting = state.meeting
      if (!meeting || !(meeting.about || meeting.clock) || meeting.id !== action.id || actorId === meeting.about || !state.players.some((p) => p.id === actorId)) return state
      // A vote on the question as it was before someone changed it does not count.
      if ((action.about ?? meeting.about) !== meeting.about || (action.sips ?? meeting.sips) !== meeting.sips) return state
      return settle({ ...state, meeting: { ...meeting, votes: { ...meeting.votes, [actorId]: !!action.yes } } }, now, here)
    }
    case 'adjourn': {
      // Nor can the accused walk out, unless nobody is left to judge them.
      if (!state.meeting || (actorId === state.meeting.about && voters(state.meeting, here).length)) return state
      const closed = { ...state, meeting: undefined }
      const accused = state.players.find((p) => p.id === state.meeting!.about)
      return accused ? record(closed, now, { kind: 'info', message: `The team let ${accused.name} off.`, sips: {} }) : closed
    }
    case 'finish': {
      const me = state.players.find((p) => p.id === actorId)
      if (!me) return state
      const sips = SIPS_PER_DRINK - (me.sips % SIPS_PER_DRINK)
      // The whole drink went, so nothing is left lined up.
      return record({ ...state, rounds: finishDrinking(state.rounds ?? [], [actorId]) }, now, {
        kind: 'finish',
        message: `${me.name} finished their drink.`,
        sips: { [me.id]: sips },
      })
    }
    case 'options': {
      const options = sanitizeOptions(action.options)
      return { ...state, options, rounds: options.drinkCheck ? state.rounds : [] }
    }
    case 'done': {
      const owing = (state.rounds ?? []).filter((r) => r.drinkers.includes(actorId) && !r.done.includes(actorId) && (action.seq === undefined ? !r.later?.includes(actorId) : r.seq === action.seq))
      const check = owing.find((r) => state.log.find((e) => e.seq === r.seq)?.kind === 'glass')
      let rounds = doneDrinking(state.rounds ?? [], actorId, action.seq)
      // An empty glass means everything owed before it has gone too, waiting or not.
      if (check) for (const r of rounds.filter((r) => r.seq < check.seq)) rounds = finishDrinking(rounds, [actorId], r.seq)
      return rounds === (state.rounds ?? rounds) ? state : { ...state, rounds }
    }
    case 'wait': {
      // The empty glass is the deadline for everything else, so it cannot be put off.
      if (state.log.find((e) => e.seq === action.seq)?.kind === 'glass') return state
      const rounds = deferDrinking(state.rounds ?? [], actorId, action.seq)
      return rounds === (state.rounds ?? rounds) ? state : { ...state, rounds }
    }
    case 'resume': {
      const me = state.players.find((p) => p.id === actorId)
      const event = state.log.find((e) => e.seq === action.seq)
      const owed = event?.sips[actorId]
      if (!me || owed === undefined) return state
      const rounds = resumeDrinking(state.rounds ?? [], actorId, action.seq, now, owed, state.options)
      if (rounds === (state.rounds ?? rounds)) return state
      // Logged so that everyone is told to watch.
      return record({ ...state, rounds }, now, { kind: 'resume', by: actorId, reason: event!.message, message: event!.kind === 'glass' ? `${me.name} is finishing their glass.` : `${me.name} is resuming ${describeSips(owed)}.`, sips: {} })
    }
    case 'undo': {
      const event = state.log.find((e) => e.seq === action.seq)
      if (!event || event.undone || !Object.keys(event.sips).length) return state
      return {
        ...state,
        cooldowns: {},
        rounds: state.rounds?.filter((r) => r.seq !== action.seq),
        // Sips taken back from before the last glass check come off what it counted, too.
        ...(state.glasses && action.seq <= state.glasses.seq && {
          glasses: { ...state.glasses, sips: Object.fromEntries(Object.entries(state.glasses.sips).map(([id, n]) => [id, Math.max(0, n - (event.sips[id] ?? 0))])) },
        }),
        players: state.players.map((p) => ({ ...p, sips: Math.max(0, p.sips - (event.sips[p.id] ?? 0)) })),
        log: state.log.map((e) => (e.seq === action.seq ? { ...e, undone: true } : e)),
      }
    }
    case 'remove':
      return { ...state, players: state.players.filter((p) => p.id !== action.playerId), meeting: state.meeting?.about === action.playerId ? undefined : state.meeting, rounds: removeDrinker(state.rounds ?? [], action.playerId) }
    case 'ruleset': {
      const ruleset = sanitizeRuleset(action.ruleset)
      const players = state.players.map((p) => ({ ...p, joinedPaceHits: 0, joinedCounters: {} }))
      const next = { ...state, ruleset, players, glasses: totals(state), pausedAt: undefined, meeting: undefined, counters: {}, cooldowns: {}, paceHits: 0, startedAt: now }
      return record(next, now, { kind: 'info', message: `Now playing: ${ruleset.name}`, sips: {} })
    }
    case 'reset': {
      const players = state.players.map((p) => ({ ...p, sips: 0, joinedPaceHits: 0, joinedCounters: {} }))
      const next = { ...state, players, counters: {}, cooldowns: {}, paceHits: 0, startedAt: now, log: [], rounds: [], firsts: [], glasses: undefined, pausedAt: undefined, meeting: undefined }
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
  // Whoever left was perhaps the last to be waited for.
  if (state.meeting && online) state = settle(state, now, online.filter((id) => state.players.some((p) => p.id === id)))
  const pace = state.ruleset.pace
  if (!pace) return state
  const due = Math.floor(played(state, now) / (pace.minutes * 60_000))
  if (due <= state.paceHits) return state
  // Checks that came and went while nobody was hosting (a computer asleep, a game picked up the next
  // day) are not asked for all at once: only the latest is.
  const missed = due - state.paceHits - 1
  if (missed) state = { ...state, paceHits: due - 1, players: state.players.map((p) => ({ ...p, joinedPaceHits: p.joinedPaceHits + missed })) }
  const owed = (p: Player, hits = due) => Math.max(0, hits - p.joinedPaceHits) * pace.sips * p.modifier
  if (pace.glass) {
    // Whole glasses, so that a half-strength player has one every other time.
    const glasses = (p: Player, hits: number) => Math.ceil(owed(p, hits) / SIPS_PER_DRINK - 1e-9)
    return glassCheck({ ...state, paceHits: due }, now, pace.minutes, (p) => glasses(p, due) - glasses(p, state.paceHits))
  }
  return catchUp({ ...state, paceHits: due }, now, 'Pace check', null, (p) => owed(p))
}
