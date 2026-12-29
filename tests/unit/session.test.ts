import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sanitizeRuleset } from '../../src/core/rulesets'
import { deriveRoom, newRoomCode, type RoomKeys } from '../../src/net/crypto'
import { makeClip, type Clip } from '../../src/sounds/clips'
import { createSession, type Session, type SessionOptions } from '../../src/net/session'

const rules = sanitizeRuleset({ name: 'T', rules: [{ id: 'all', type: 'all', trigger: 'wipe', sips: 3 }] })

/** In-memory relay. Encryption is skipped so fake timers can drive everything. */
function hub() {
  const peers = new Set<(d: string) => void>()
  const state = { drop: 0 }
  const connect: SessionOptions['connect'] = (onData, onStatus) => {
    peers.add(onData)
    queueMicrotask(() => onStatus(1, 1))
    return {
      send(d) {
        if (state.drop > 0) return void state.drop--
        peers.forEach((p) => p(d))
      },
      close: () => void peers.delete(onData),
    }
  }
  return { connect, state }
}
const keys: RoomKeys = { topic: 't', seal: async (v) => JSON.stringify(v), open: async (d) => JSON.parse(d) }
const run = (ms = 50) => vi.advanceTimersByTimeAsync(ms)

describe('session', () => {
  const open: Session[] = []
  let net: ReturnType<typeof hub>
  const join = (name: string, host?: SessionOptions['host']) => {
    const s = createSession({ keys, connect: net.connect, host, profile: { id: name, name, modifier: 1 }, onChange: () => {} })
    open.push(s)
    return s
  }
  const scores = (s: Session) => s.view().snap!.game.players.map((p) => `${p.name}:${p.sips}`)

  beforeEach(() => {
    vi.useFakeTimers()
    net = hub()
  })
  afterEach(async () => {
    await Promise.all(open.splice(0).map((s) => s.close()))
    vi.useRealTimers()
  })

  it('a strength the host sets holds until handed back, and everyone is told', async () => {
    const host = join('Ann', { ruleset: rules })
    await run()
    const guest = join('Bo')
    await run()
    const told = () => guest.view().snap!.game.log.at(-1)!.message
    guest.act({ type: 'profile', name: 'Bo', modifier: 0.5 })
    await run()
    expect(told()).toBe('Bo set their drinking strength to ½×, from 1×.')
    host.act({ type: 'strength', playerId: 'Bo', modifier: 2 })
    await run()
    expect(told()).toBe("Ann set Bo's drinking strength to 2×, from ½×.")
    // Bo cannot set anyone's, and Bo's device repeating its own choice changes nothing.
    guest.act({ type: 'strength', playerId: 'Ann', modifier: 2 })
    guest.act({ type: 'profile', name: 'Bob', modifier: 0.75 })
    await run(5000)
    expect(host.view().snap!.game.players.map((p) => [p.name, p.modifier])).toEqual([['Ann', 1], ['Bob', 2]])
    host.act({ type: 'strength', playerId: 'Bo', modifier: null })
    await run(5000)
    expect(host.view().snap!.game.players.find((p) => p.id === 'Bo')).toMatchObject({ modifier: 0.75 })
    expect(told()).toBe('Bob chooses their own drinking strength again: ¾×.')
  })

  it('syncs a guest with the host', async () => {
    const host = join('Ann', { ruleset: rules })
    await run()
    const guest = join('Bo')
    await run()
    expect(scores(guest)).toEqual(['Ann:0', 'Bo:0'])
    guest.act({ type: 'trigger', ruleId: 'all' })
    await run()
    expect(scores(host)).toEqual(['Ann:3', 'Bo:3'])
    expect(scores(guest)).toEqual(['Ann:3', 'Bo:3'])
    expect(guest.view().pending).toBe(0)
  })

  it('retries lost messages without counting twice', async () => {
    const host = join('Ann', { ruleset: rules })
    const guest = join('Bo')
    await run(2000)
    net.state.drop = 1 // the request is lost
    guest.act({ type: 'finish' })
    await run(4000)
    expect(scores(host)).toEqual(['Ann:0', 'Bo:20'])
    guest.act({ type: 'finish' })
    net.state.drop = 0
    await run()
    expect(scores(host)).toEqual(['Ann:0', 'Bo:40'])
    // now the reply is lost instead
    guest.act({ type: 'finish' })
    await Promise.resolve()
    await run(0)
    net.state.drop = 1
    await run(10_000)
    expect(scores(host)).toEqual(['Ann:0', 'Bo:60'])
    expect(scores(guest)).toEqual(['Ann:0', 'Bo:60'])
  })

  it('lets a guest take over, and the old host follows on return', async () => {
    const host = join('Ann', { ruleset: rules })
    const guest = join('Bo')
    await run(2000)
    guest.takeOver()
    await run()
    expect(guest.view().isHost).toBe(true)
    expect(host.view().isHost).toBe(false)
    host.act({ type: 'trigger', ruleId: 'all' })
    await run()
    expect(scores(guest)).toEqual(['Ann:3', 'Bo:3'])
  })

  it('resumes a saved game with its scores', async () => {
    const host = join('Ann', { ruleset: rules })
    await run()
    host.act({ type: 'trigger', ruleId: 'all' })
    const saved = host.view().snap!
    await host.close()
    const again = join('Ann', { resume: saved })
    const guest = join('Bo')
    await run(2000)
    expect(scores(guest)).toEqual(['Ann:3', 'Bo:0'])
    expect(again.view().snap!.epoch).toBe(2)
  })

  it('keeps waiting for friends when the host restarts or someone takes over', async () => {
    const host = join('Ann', { ruleset: rules })
    const guest = join('Bo')
    const third = join('Cy')
    await run(3000)
    host.act({ type: 'trigger', ruleId: 'all' })
    await run()
    const open = (s: any) => s.view().snap!.game.rounds.map((r: any) => r.drinkers.length)
    expect(open(host)).toEqual([3])
    const saved = JSON.parse(JSON.stringify(host.view().snap!))
    await host.close()
    await run(8000)
    const again = join('Ann', { resume: saved })
    await run(3000)
    expect(open(again)).toEqual([3])
    expect(open(guest)).toEqual([3])
    expect(again.view().snap!.online).toHaveLength(3)
    await again.close()
    guest.takeOver()
    await run(2000)
    expect(open(third)).toEqual([3])
  })

  it('tells guests when the host ends the game', async () => {
    const host = join('Ann', { ruleset: rules })
    const guest = join('Bo')
    await run(2000)
    await host.close(true)
    await run()
    expect(guest.view().ended).toBe(true)
  })
})

describe('soundboard', () => {
  it('sends a clip to a friend who does not have it, then plays it', async () => {
    vi.useRealTimers()
    const net = hub()
    const clip = await makeClip({ name: 'Horn', emoji: '📯', mime: 'audio/mpeg', data: 'QUJD'.repeat(15_000) })
    const device = (name: string, have: Clip[], host?: SessionOptions['host']) => {
      const played: string[] = []
      const saved = new Map(have.map((c) => [c.id, c]))
      const sounds = { get: async (id: string) => saved.get(id), save: async (c: Clip) => void saved.set(c.id, c), play: (c: Clip) => void played.push(c.name) }
      const session = createSession({ keys, connect: net.connect, host, sounds, profile: { id: name, name, modifier: 1 }, onChange: () => {} })
      return { session, played, saved }
    }
    const ann = device('Ann', [clip], { ruleset: rules })
    const bo = device('Bo', [])
    await new Promise((r) => setTimeout(r, 50))
    ann.session.playSound(clip)
    ann.session.playSound(clip) // too soon: ignored
    await vi.waitFor(() => expect(bo.played).toEqual(['Horn']), { timeout: 3000 })
    expect(ann.played).toEqual(['Horn'])
    expect(bo.saved.get(clip.id)!.data).toBe(clip.data)
    await Promise.all([ann.session.close(), bo.session.close()])
  })
})

describe('room encryption', () => {
  it('opens only with the same code', async () => {
    const code = newRoomCode()
    const [a, b, c] = await Promise.all([deriveRoom(code), deriveRoom(code), deriveRoom(newRoomCode())])
    const sealed = await a.seal({ hi: 1 })
    expect(a.topic).toBe(b.topic)
    expect(await b.open(sealed)).toEqual({ hi: 1 })
    await expect(c.open(sealed)).rejects.toThrow()
  })
})
