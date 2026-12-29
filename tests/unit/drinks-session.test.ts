import { describe, expect, it, vi } from 'vitest'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { RoomKeys } from '../../src/net/crypto'
import { createSession, type SessionOptions } from '../../src/net/session'

const rules = sanitizeRuleset({ name: 'T', rules: [{ id: 'all', type: 'all', trigger: 'wipe', sips: 3 }] })
const keys: RoomKeys = { topic: 't', seal: async (v) => JSON.stringify(v), open: async (d) => JSON.parse(d) }

describe('drink rounds and camera signals over a session', () => {
  it('delivers signals to everyone else, and sets aside a drink whose drinker disconnects', async () => {
    vi.useFakeTimers()
    const peers = new Set<(d: string) => void>()
    const connect: SessionOptions['connect'] = (onData, onStatus) => {
      peers.add(onData)
      queueMicrotask(() => onStatus(1, 1))
      return { send: (d) => peers.forEach((p) => p(d)), close: () => void peers.delete(onData) }
    }
    const got: Record<string, unknown[]> = { Ann: [], Bo: [] }
    const join = (name: string, host?: SessionOptions['host']) =>
      createSession({ keys, connect, host, profile: { id: name, name, modifier: 1 }, onChange: () => {}, onSignal: (d) => got[name].push(d) })
    const ann = join('Ann', { ruleset: rules })
    const bo = join('Bo')
    await vi.advanceTimersByTimeAsync(2000)

    bo.signal({ k: 'here' })
    await vi.advanceTimersByTimeAsync(50)
    expect(got).toEqual({ Ann: [{ k: 'here' }], Bo: [] })

    ann.act({ type: 'trigger', ruleId: 'all' })
    ann.act({ type: 'done' })
    await vi.advanceTimersByTimeAsync(50)
    expect(bo.view().snap!.game.rounds).toMatchObject([{ drinkers: ['Ann', 'Bo'], done: ['Ann'] }])

    await bo.close()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(ann.view().snap!.game.rounds).toMatchObject([{ later: ['Bo'], done: ['Ann'] }])
    await ann.close()
    vi.useRealTimers()
  })
})
