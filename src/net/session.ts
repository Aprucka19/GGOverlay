import { apply, newGame, tick, setProfile } from '../core/engine'
import { cleanJam } from '../core/jam'
import { newId, sanitizeRuleset } from '../core/rulesets'
import type { Action, GameState, Ruleset } from '../core/types'
import { MAX_BASE64, makeClip, type Clip } from '../sounds/clips'
import type { RoomKeys } from './crypto'
import type { Transport } from './relay'

/**
 * One device in a room. The host owns the game state and is the only one that changes it;
 * everyone else sends requests and receives whole snapshots, so nobody can drift out of sync.
 */

export interface Profile {
  id: string
  name: string
  modifier: number
}

export interface Snapshot {
  game: GameState
  /** Bumped each time someone takes over hosting; the higher epoch wins. */
  epoch: number
  rev: number
  hostDevice: string
  /** Player ids heard from recently. */
  online: string[]
  /** Request ids the host has already handled. */
  done: string[]
  /** App version of the host; missing from 2.0. */
  version?: string
}

type Wire = { from: string } & (
  | { t: 'hello'; player: Profile }
  | { t: 'ping'; playerId: string }
  | { t: 'act'; id: string; playerId: string; action: Action }
  | { t: 'state'; snap: Snapshot }
  | { t: 'beat'; epoch: number; rev: number; online: string[] }
  | { t: 'end' }
  | { t: 'sound'; id: string }
  | { t: 'rtc'; data: unknown }
  | { t: 'want'; id: string; of: string }
  | { t: 'chunk'; id: string; i: number; n: number; data: string; name: string; emoji: string; mime: string }
)

/** Relays cap message size, so clips travel in pieces, spaced out to stay within rate limits. */
const CHUNK = 20_000
const CHUNK_GAP_MS = 120
/** How often one device may trigger a sound. */
export const SOUND_GAP_MS = 1500

export interface SoundHooks {
  get(id: string): Promise<Clip | undefined>
  save(clip: Clip): Promise<void>
  play(clip: Clip): void
}

export interface SessionView {
  isHost: boolean
  snap: Snapshot | null
  relays: { connected: number; total: number }
  /** Milliseconds since the host was last heard. */
  hostSilentMs: number
  pending: number
  problem: string
  ended: boolean
  /** Set when this device and the host run different versions of the app. */
  versionNote: string
}

export const BEAT_MS = 6000
export const OFFLINE_MS = 20_000
const RETRY_MS = 2500
/** Long enough to outlast a host who is restarting. */
const MAX_TRIES = 14

export interface SessionOptions {
  keys: RoomKeys
  connect: (onData: (d: string) => void, onStatus: (c: number, t: number) => void) => Transport
  profile: Profile
  /** Present when hosting: either a fresh game or a saved snapshot to resume. */
  host?: { ruleset: Ruleset } | { resume: Snapshot }
  onChange: (view: SessionView) => void
  sounds?: SoundHooks
  /** Camera setup messages from another device. */
  onSignal?: (data: unknown) => void
  version?: string
  now?: () => number
}

export function createSession(opts: SessionOptions) {
  const now = opts.now ?? Date.now
  const device = newId() + newId()
  let profile = opts.profile
  let snap: Snapshot | null = null
  let isHost = !!opts.host
  let relays = { connected: 0, total: 0 }
  let lastHost = now()
  let lastBeat = 0
  let problem = ''
  let ended = false
  let closed = false
  const lastSeen = new Map<string, number>()
  const pending = new Map<string, { action: Action; at: number; tries: number }>()

  /** On becoming host: whoever was here still is, until they have had time to say so. Otherwise their
   *  drinks would be let go, and a vote would pass on the host's word alone. */
  const expect = (ids: string[]) => ids.forEach((id) => lastSeen.set(id, now()))

  if (opts.host) {
    if ('resume' in opts.host) {
      const old = opts.host.resume
      expect(old.online)
      snap = { ...old, epoch: old.epoch + 1, hostDevice: device }
    } else {
      snap = { game: newGame(opts.host.ruleset, now()), epoch: 1, rev: 0, hostDevice: device, online: [], done: [] }
    }
    snap = { ...snap, game: setProfile(snap.game, profile.id, profile.name, profile.modifier, now()) }
  }

  const lastSound = new Map<string, number>()
  const incoming = new Map<string, { parts: string[]; got: number; play: boolean }>()
  const serving = new Set<string>()

  async function sendClip(id: string) {
    const clip = await opts.sounds?.get(id)
    if (!clip || serving.has(id)) return
    serving.add(id)
    const n = Math.ceil(clip.data.length / CHUNK)
    for (let i = 0; i < n && !closed; i++) {
      const { name, emoji, mime } = clip
      await send({ t: 'chunk', id, i, n, data: clip.data.slice(i * CHUNK, (i + 1) * CHUNK), name, emoji, mime })
      await new Promise((r) => setTimeout(r, CHUNK_GAP_MS))
    }
    serving.delete(id)
  }

  /** Soundboard traffic goes straight between devices; the host plays no special part. */
  async function handleSound(msg: Wire) {
    const sounds = opts.sounds
    if (!sounds) return
    if (msg.t === 'sound') {
      if (now() - (lastSound.get(msg.from) ?? -Infinity) < SOUND_GAP_MS) return
      lastSound.set(msg.from, now())
      const clip = await sounds.get(msg.id)
      if (clip) return sounds.play(clip)
      // Not on this device yet: fetch it from whoever played it.
      incoming.set(msg.id, { parts: [], got: 0, play: true })
      send({ t: 'want', id: msg.id, of: msg.from })
    } else if (msg.t === 'want' && msg.of === device) {
      await sendClip(msg.id)
    } else if (msg.t === 'chunk') {
      const entry = incoming.get(msg.id)
      const max = Math.ceil(MAX_BASE64 / CHUNK)
      if (!entry || !(msg.n <= max && msg.i >= 0 && msg.i < msg.n) || typeof msg.data !== 'string') return
      if (entry.parts[msg.i] === undefined) entry.got++
      entry.parts[msg.i] = msg.data.slice(0, CHUNK)
      if (entry.got < msg.n) return
      incoming.delete(msg.id)
      const clip = await makeClip({ name: msg.name, emoji: msg.emoji, mime: msg.mime, data: entry.parts.join('') })
      if (clip.id !== msg.id) return
      await sounds.save(clip)
      if (entry.play) sounds.play(clip)
    }
  }

  const view = (): SessionView => ({
    isHost,
    snap,
    relays,
    hostSilentMs: isHost ? 0 : now() - lastHost,
    pending: pending.size,
    problem,
    ended,
    versionNote: versionNote(),
  })
  function versionNote() {
    if (isHost || !snap || !opts.version) return ''
    const order = opts.version.localeCompare(snap.version ?? '0', undefined, { numeric: true })
    if (order < 0) return 'The host has a newer GGOverlay. Update yours.'
    return order > 0 ? 'The host is on an older GGOverlay. Ask them to update.' : ''
  }
  const emit = () => !closed && opts.onChange(view())

  // Sealing is async; chain so messages leave in the order they were made.
  let queue: Promise<unknown> = Promise.resolve()
  type Outgoing = Wire extends infer W ? (W extends Wire ? Omit<W, 'from'> : never) : never
  function send(msg: Outgoing) {
    queue = queue
      .then(async () => transport.send(await opts.keys.seal({ ...msg, from: device })))
      .catch((e) => console.warn('send failed', e))
    return queue
  }

  function online(): string[] {
    const cutoff = now() - OFFLINE_MS
    const ids = new Set([profile.id])
    for (const [id, at] of lastSeen) if (at > cutoff) ids.add(id)
    return [...ids].sort()
  }

  /** Host only: adopt a new game state (if changed) and tell everyone. */
  function publish(game: GameState, doneId?: string) {
    snap = {
      ...snap!,
      game,
      rev: snap!.rev + 1,
      version: opts.version,
      online: online(),
      done: doneId ? [...snap!.done, doneId].slice(-40) : snap!.done,
    }
    send({ t: 'state', snap })
    emit()
  }

  const outranks = (other: Snapshot) =>
    other.epoch > snap!.epoch || (other.epoch === snap!.epoch && other.hostDevice > device)

  // Browsers slow timers in background tabs but still deliver messages, so beats and
  // pings are also sent in reply to each other.
  function beat() {
    if (now() - lastBeat < BEAT_MS) return
    lastBeat = now()
    if (!isHost) return void send({ t: 'ping', playerId: profile.id })
    snap = { ...snap!, online: online() }
    send({ t: 'beat', epoch: snap.epoch, rev: snap.rev, online: snap.online })
  }

  function handle(msg: Wire) {
    if (msg.from === device) return
    if (msg.t === 'rtc') return opts.onSignal?.(msg.data)
    if (msg.t === 'sound' || msg.t === 'want' || msg.t === 'chunk') return void handleSound(msg).catch(() => {})
    if (isHost) {
      if (msg.t === 'hello') {
        lastSeen.set(msg.player.id, now())
        publish(setProfile(snap!.game, msg.player.id, msg.player.name, msg.player.modifier, now()))
      } else if (msg.t === 'ping') {
        lastSeen.set(msg.playerId, now())
        beat()
      } else if (msg.t === 'act') {
        lastSeen.set(msg.playerId, now())
        // A repeat means our reply was lost: answer again without applying twice.
        if (snap!.done.includes(msg.id)) send({ t: 'state', snap: snap! })
        // Only the host may fix someone's strength, and the host does not send it.
        else publish(msg.action.type === 'strength' ? snap!.game : apply(snap!.game, msg.playerId, msg.action, now(), online()), msg.id)
      } else if (msg.t === 'state' && outranks(msg.snap)) {
        // Someone else took over while we were away.
        isHost = false
        snap = null
        adopt(msg.snap)
      }
      return
    }
    if (msg.t === 'state') adopt(msg.snap)
    else if (msg.t === 'beat' && snap) {
      if (msg.epoch < snap.epoch) return
      lastHost = now()
      if (msg.epoch !== snap.epoch || msg.rev !== snap.rev) hello()
      else snap = { ...snap, online: msg.online }
      beat()
      emit()
    } else if (msg.t === 'end') {
      ended = true
      if (snap) snap = { ...snap, game: { ...snap.game, jam: undefined } }
      emit()
    }
  }

  function adopt(next: Snapshot) {
    if (snap && (next.epoch < snap.epoch || (next.epoch === snap.epoch && next.rev < snap.rev))) return
    let game: GameState
    try {
      game = { ...next.game, ruleset: sanitizeRuleset(next.game.ruleset), jam: cleanJam(next.game.jam) }
    } catch {
      return
    }
    snap = { ...next, game }
    lastHost = now()
    ended = false
    problem = ''
    for (const id of next.done) pending.delete(id)
    // Removed by the host, or the host restarted without us: ask to be let back in.
    if (!game.players.some((p) => p.id === profile.id)) hello()
    emit()
  }

  let lastHello = 0
  function hello() {
    if (now() - lastHello < 1500) return
    lastHello = now()
    send({ t: 'hello', player: profile })
  }

  const transport = opts.connect(
    (data) => {
      opts.keys
        .open(data)
        .then((msg) => !closed && handle(msg as Wire))
        .catch(() => {
          /* not for us, or tampered with */
        })
    },
    (connected, total) => {
      const first = relays.connected === 0 && connected > 0
      relays = { connected, total }
      if (first && !closed) {
        if (isHost) publish(snap!.game)
        else hello()
      }
      emit()
    },
  )

  function heartbeat() {
    if (closed) return
    const t = now()
    if (isHost) {
      const game = tick(snap!.game, t, online())
      if (game !== snap!.game) publish(game)
      else beat()
    } else {
      if (!snap) hello()
      else beat()
      for (const [id, p] of pending) {
        if (t - p.at < RETRY_MS) continue
        if (p.tries >= MAX_TRIES) {
          pending.delete(id)
          problem = 'The host did not answer, so that did not count.'
        } else {
          pending.set(id, { ...p, at: t, tries: p.tries + 1 })
          send({ t: 'act', id, playerId: profile.id, action: p.action })
        }
      }
    }
    emit()
  }
  const timer = setInterval(heartbeat, 1000)

  return {
    view,
    act(action: Action) {
      if (action.type === 'profile') profile = { ...profile, name: action.name, modifier: action.modifier }
      problem = ''
      if (isHost) publish(apply(snap!.game, profile.id, action, now(), online()))
      else {
        const id = newId() + newId()
        pending.set(id, { action, at: now(), tries: 1 })
        send({ t: 'act', id, playerId: profile.id, action })
        emit()
      }
    },
    /** Send a camera setup message to every other device. */
    signal(data: unknown) {
      send({ t: 'rtc', data })
    },
    /** Play a clip for everyone in the room, including this device. */
    playSound(clip: Clip) {
      if (now() - (lastSound.get(device) ?? -Infinity) < SOUND_GAP_MS) return
      lastSound.set(device, now())
      opts.sounds?.play(clip)
      send({ t: 'sound', id: clip.id })
    },
    /** Become host using the last snapshot, for when the host is gone. */
    takeOver() {
      if (isHost || !snap) return
      isHost = true
      expect(snap.online)
      pending.clear()
      snap = { ...snap, epoch: snap.epoch + 1, hostDevice: device }
      publish(snap.game)
    },
    /** Leave; a host passing `end` tells everyone the game is over. */
    async close(end = false) {
      clearInterval(timer)
      if (end && isHost) await send({ t: 'end' })
      else await queue
      closed = true
      transport.close()
    },
  }
}

export type Session = ReturnType<typeof createSession>
