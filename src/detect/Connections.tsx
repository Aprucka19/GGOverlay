import { useState } from 'preact/hooks'
import { act, type AppState } from '../app/controller'
import { playerColor } from '../app/screens/Board'
import { Sheet } from '../app/ui'
import type { Player, Ruleset } from '../core/types'
import { detectApi } from './AutoDetect'
import { useConfig } from './config'
import { GAMES, ruleFor, type GameDefinition } from './games'
import './detect.css'

const gameOf = (id: string) => GAMES.find((g) => g.id === id)
const automatic = (game: GameDefinition, ruleset: Ruleset) => {
  const ids = new Set(game.bindings.map((b) => ruleFor(game, b.event, ruleset)?.id).filter(Boolean))
  return ruleset.rules.filter((r) => ids.has(r.id))
}

type Tone = 'connected' | 'waiting' | 'problem' | 'off' | 'away'
function describe(p: Player, online: boolean): { tone: Tone; short: string; long: string } {
  if (!online) return { tone: 'away', short: 'Away', long: 'Not in the room right now.' }
  if (!p.link) return { tone: 'off', short: 'Not set up', long: 'No game connected.' }
  const name = gameOf(p.link.game)?.name ?? p.link.game
  const extras = [p.link.screen && 'reading HP', p.link.mates && 'also reporting their teammate'].filter(Boolean)
  const tail = extras.length ? ` · ${extras.join(' · ')}` : ''
  if (p.link.state === 'problem') return { tone: 'problem', short: 'Needs attention', long: `${name}${tail}. ${p.link.note ?? ''}` }
  if (p.link.state === 'waiting') return { tone: 'waiting', short: 'Game not running', long: `${name}${tail}. Waiting for the game to start.` }
  return { tone: 'connected', short: 'Connected', long: `${name}${tail}` }
}

/** Who at the table is hooked up to their game, at a glance. Opens the full panel. */
export function ConnectionsStrip({ app }: { app: AppState }) {
  const [open, setOpen] = useState(false)
  const snap = app.view?.snap
  if (!snap) return null
  const me = snap.game.players.find((p) => p.id === app.meId)
  return (
    <>
      <button class="connections-strip" onClick={() => setOpen(true)}>
        <b>🔌 Connections</b>
        {snap.game.players.map((p) => {
          const d = describe(p, snap.online.includes(p.id))
          return (
            <span class="chip">
              <i class={`dot ${d.tone}`} />
              {p.name}: {d.short}
            </span>
          )
        })}
        {detectApi && me && !me.link && <span class="cta">Connect your game ›</span>}
      </button>
      {open && (
        <Sheet title="Connections" onClose={() => setOpen(false)}>
          <Connections app={app} />
        </Sheet>
      )}
    </>
  )
}

/** Set up this computer, and see what everyone else has set up. */
export function Connections({ app }: { app: AppState }) {
  const snap = app.view?.snap
  if (!snap) return null
  const { game } = snap
  const fired = game.log.filter((e) => e.auto).slice(-5).reverse()
  return (
    <div class="connections">
      <YourGame ruleset={game.ruleset} />
      <h3>At the table</h3>
      <ul class="plain people">
        {game.players.map((p) => {
          const d = describe(p, snap.online.includes(p.id))
          const linked = p.link && gameOf(p.link.game)
          return (
            <li key={p.id} style={{ '--who': playerColor(p.id) }}>
              <div class="row">
                <b class="grow">
                  {p.name}
                  {p.id === app.meId && <small> (you)</small>}
                </b>
                <span class="chip">
                  <i class={`dot ${d.tone}`} />
                  {d.short}
                </span>
              </div>
              <small>
                {d.long}
                {linked && ` · ${automatic(linked, game.ruleset).length} of ${game.ruleset.rules.length} rules automatic`}
              </small>
            </li>
          )
        })}
      </ul>
      {fired.length > 0 && (
        <>
          <h3>Fired automatically</h3>
          <ul class="plain fired">
            {fired.map((e) => (
              <li class="row" key={e.seq}>
                <span class="grow">{e.undone ? <s>{e.message}</s> : e.message}</span>
                {!e.undone && <button onClick={() => act({ type: 'undo', seq: e.seq })}>Undo</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function YourGame({ ruleset }: { ruleset: Ruleset }) {
  const [config, change] = useConfig()
  const game = gameOf(config.game)
  if (!detectApi)
    return <p class="notice">To have rules fire by themselves, open GGOverlay as the desktop app on the computer you play on.</p>
  const rules = game ? automatic(game, ruleset) : []
  return (
    <section class="your-game">
      <label>
        Your game on this computer
        <select value={config.game} onChange={(e) => change({ game: e.currentTarget.value })}>
          <option value="">Not connected</option>
          {GAMES.map((g) => <option value={g.id}>{g.name}</option>)}
        </select>
      </label>
      {!game && <p class="muted">Everyone connects their own game, on their own computer. Each computer only reports what happens to its player.</p>}
      {game && (
        <>
          <p class="muted">Reads the game's own log and save on this computer. Only the rule that fired and whether you are connected are shared.</p>
          <label class="check">
            <input type="checkbox" checked={config.screen} onChange={(e) => change({ screen: e.currentTarget.checked })} />
            <span>Also read my HP from the game window (Mac, experimental). Pictures are never saved or sent.</span>
          </label>
          <label class="check">
            <input type="checkbox" checked={config.mates} onChange={(e) => change({ mates: e.currentTarget.checked })} />
            <span>I host the co-op run: also report my teammate's curses, untouched fights and lost throws</span>
          </label>
          <details>
            <summary>
              {rules.length} of {ruleset.rules.length} rules fire automatically
            </summary>
            <ul class="plain">{rules.map((r) => <li>{r.trigger}</li>)}</ul>
          </details>
        </>
      )}
    </section>
  )
}
