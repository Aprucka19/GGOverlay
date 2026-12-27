import { useEffect, useRef, useState } from 'preact/hooks'
import { act, useApp } from '../app/controller'
import { toAction } from './autofire'
import { GAMES, ruleFor, type Detection } from './games'
import './detect.css'

interface Config {
  game: string
  screen: boolean
  mates: boolean
}
interface DetectApi {
  set(config: Config | null): void
  onEvent(cb: (found: Detection) => void): () => void
  onStatus(cb: (text: string) => void): () => void
}
const api: DetectApi | undefined = (globalThis as any).ggDetect

const KEY = 'gg.detect'
const load = (): Config => {
  try {
    return { game: '', screen: false, mates: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { game: '', screen: false, mates: false }
  }
}

/** Desktop only, during a game: opt in to rules firing by themselves, and see and undo what did. */
export function AutoDetect() {
  const app = useApp()
  const [config, setConfig] = useState(load)
  const [problem, setProblem] = useState('')
  const latest = useRef(app)
  latest.current = app
  const game = GAMES.find((g) => g.id === config.game)

  const change = (patch: Partial<Config>) => {
    const next = { ...config, ...patch }
    localStorage.setItem(KEY, JSON.stringify(next))
    setConfig(next)
    setProblem('')
  }

  useEffect(() => {
    if (!api) return
    const offEvent = api.onEvent((found) => {
      const { view, meId } = latest.current
      const action = view?.snap && toAction(found, view.snap.game, meId)
      if (action) act(action)
    })
    const offStatus = api.onStatus(setProblem)
    return () => (offEvent(), offStatus())
  }, [])

  useEffect(() => {
    api?.set(config.game ? config : null)
    return () => api?.set(null)
  }, [config.game, config.screen, config.mates])

  const snap = app.view?.snap
  if (!api || !snap) return null
  const bound = game ? game.bindings.filter((b) => ruleFor(game, b.event, snap.game.ruleset)).length : 0
  const fired = snap.game.log.filter((e) => e.auto).slice(-5).reverse()

  return (
    <details class="auto-detect">
      <summary>Auto-detect: {game ? `${game.name}, ${bound} of ${snap.game.ruleset.rules.length} rules` : 'off'}</summary>
      <label>
        Game on this computer
        <select value={config.game} onChange={(e) => change({ game: e.currentTarget.value })}>
          <option value="">Off</option>
          {GAMES.map((g) => <option value={g.id}>{g.name}</option>)}
        </select>
      </label>
      {game && (
        <>
          <p class="muted">Reads the game's own log and save on this computer. Only the rule that fired is shared.</p>
          <label class="check">
            <input type="checkbox" checked={config.screen} onChange={(e) => change({ screen: e.currentTarget.checked })} />
            <span>Also read my HP from the game window (Mac, experimental). Pictures are never saved or sent.</span>
          </label>
          <label class="check">
            <input type="checkbox" checked={config.mates} onChange={(e) => change({ mates: e.currentTarget.checked })} />
            <span>When hosting, also report my teammate's curses, untouched fights and lost throws</span>
          </label>
          {problem && <p class="muted">{problem}</p>}
          <ul class="plain">
            {fired.map((e) => (
              <li class="row">
                <span class="grow">{e.undone ? <s>{e.message}</s> : e.message}</span>
                {!e.undone && <button onClick={() => act({ type: 'undo', seq: e.seq })}>Undo</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  )
}
