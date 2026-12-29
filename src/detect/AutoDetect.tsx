import { useEffect, useRef, useState } from 'preact/hooks'
import { act, useApp } from '../app/controller'
import type { Link } from '../core/types'
import { desktop } from '../app/desktop'
import { automaticRules, eventOf } from '../core/integrations'
import { coversMate, toActions, type Detection } from './autofire'
import { useConfig, type Config } from './config'

interface DetectApi {
  set(config: Config | null): void
  onEvent(cb: (found: Detection) => void): () => void
  onStatus(cb: (text: string) => void): () => void
  onRunning(cb: (running: boolean) => void): () => void
  onName(cb: (name: string) => void): () => void
}
/** Only the desktop app can watch a game. */
export const detectApi: DetectApi | undefined = (globalThis as any).ggDetect

/**
 * Draws nothing. Lives in the app window for as long as a game is open: runs this computer's
 * detector, turns what it sees into rules, and tells the table whether we are connected.
 */
export function AutoDetect() {
  const app = useApp()
  const [config] = useConfig()
  const [problem, setProblem] = useState('')
  const [running, setRunning] = useState(false)
  const [name, setName] = useState('')
  const latest = useRef(app)
  latest.current = app

  useEffect(() => {
    if (!detectApi) return
    const offEvent = detectApi.onEvent((found) => {
      const { view, meId } = latest.current
      if (view?.snap) toActions(found, view.snap.game, meId, view.snap.online).forEach(act)
    })
    const offStatus = detectApi.onStatus(setProblem)
    const offRunning = detectApi.onRunning(setRunning)
    const offName = detectApi.onName(setName)
    return () => (offEvent(), offStatus(), offRunning(), offName())
  }, [])

  // Only watch while the rules in play are for the connected game, and only read the screen if
  // one of them needs it.
  const ruleset = app.view?.snap?.game.ruleset
  const active = !!config.game && ruleset?.game === config.game
  const screen =
    active && config.screen && desktop?.platform === 'darwin' && automaticRules(ruleset!).some((r) => eventOf(ruleset!.game, r.event)!.needs === 'screen')

  const mates = active && coversMate(config.game, config.mates, app.view!.snap!.game.players, app.meId)

  useEffect(() => {
    setProblem('')
    setRunning(false)
    setName('')
    detectApi?.set(active ? { game: config.game, screen, mates } : null)
    return () => detectApi?.set(null)
  }, [active, config.game, screen, mates])

  const me = app.view?.snap?.game.players.find((p) => p.id === app.meId)
  const link: Link | null = active
    ? {
        game: config.game,
        state: !running ? 'waiting' : problem ? 'problem' : 'connected',
        screen,
        mates,
        ...(name && { name }),
        ...(running && problem && { note: problem }),
      }
    : null
  const mine = JSON.stringify(link)
  const theirs = JSON.stringify(me?.link ?? null)
  useEffect(() => {
    // A browser (such as a phone used as a remote) must not overwrite what the computer says.
    if (detectApi && me && mine !== theirs) act({ type: 'link', link })
  }, [mine, theirs, !!me])

  return null
}
