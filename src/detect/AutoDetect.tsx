import { useEffect, useRef, useState } from 'preact/hooks'
import { act, useApp } from '../app/controller'
import type { Link } from '../core/types'
import { toAction } from './autofire'
import { useConfig, type Config } from './config'
import type { Detection } from './games'

interface DetectApi {
  set(config: Config | null): void
  onEvent(cb: (found: Detection) => void): () => void
  onStatus(cb: (text: string) => void): () => void
  onRunning(cb: (running: boolean) => void): () => void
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
  const latest = useRef(app)
  latest.current = app

  useEffect(() => {
    if (!detectApi) return
    const offEvent = detectApi.onEvent((found) => {
      const { view, meId } = latest.current
      const action = view?.snap && toAction(found, view.snap.game, meId)
      if (action) act(action)
    })
    const offStatus = detectApi.onStatus(setProblem)
    const offRunning = detectApi.onRunning(setRunning)
    return () => (offEvent(), offStatus(), offRunning())
  }, [])

  useEffect(() => {
    setProblem('')
    setRunning(false)
    detectApi?.set(config.game ? config : null)
    return () => detectApi?.set(null)
  }, [config.game, config.screen, config.mates])

  const me = app.view?.snap?.game.players.find((p) => p.id === app.meId)
  const link: Link | null = config.game
    ? {
        game: config.game,
        state: !running ? 'waiting' : problem ? 'problem' : 'connected',
        screen: config.screen,
        mates: config.mates,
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
