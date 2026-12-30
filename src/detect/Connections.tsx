import { OpenSettings } from '../app/OpenSettings'
import { logLine } from '../core/format'
import { useState } from 'preact/hooks'
import { act, type AppState } from '../app/controller'
import { playerColor } from '../app/screens/Board'
import { Sheet } from '../app/ui'
import { desktop } from '../app/desktop'
import { automaticRules, coveredRules, eventOf, integration, type Integration } from '../core/integrations'
import type { Player, Ruleset } from '../core/types'
import { detectApi } from './AutoDetect'
import { coversMate } from './autofire'
import { useConfig } from './config'
import './detect.css'

type Tone = 'connected' | 'waiting' | 'problem' | 'off' | 'away'
function describe(p: Player, online: boolean, game: string): { tone: Tone; short: string; long: string } {
  if (!online) return { tone: 'away', short: 'Away', long: 'Not in the room right now.' }
  if (!p.link || p.link.game !== game) return { tone: 'off', short: 'Not set up', long: 'No game connected.' }
  const name = integration(game)?.name ?? game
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
  // A manual ruleset has nothing to connect to.
  if (!snap?.game.ruleset.game) return null
  const id = snap.game.ruleset.game
  const game = integration(id)
  if (!game) return <p class="notice">This ruleset is automatic for a game this version does not know. Update GGOverlay, or report by hand.</p>
  const me = snap.game.players.find((p) => p.id === app.meId)
  return (
    <>
      <button class="connections-strip" onClick={() => setOpen(true)}>
        <b>⚡ {game.name}</b>
        {snap.game.players.map((p) => {
          const d = describe(p, snap.online.includes(p.id), id)
          return (
            <span class="chip">
              <i class={`dot ${d.tone}`} />
              {p.name}: {d.short}
            </span>
          )
        })}
        {detectApi && me && me.link?.game !== id && <span class="cta">Connect your game ›</span>}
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
  const game = integration(snap?.game.ruleset.game)
  if (!snap || !game) return null
  const { ruleset, players, log } = snap.game
  const fired = log.filter((e) => e.auto).slice(-5).reverse()
  const total = automaticRules(ruleset).length
  return (
    <div class="connections">
      <YourGame game={game} ruleset={ruleset} players={players} meId={app.meId} />
      {players.find((p) => p.id === app.meId)?.link?.note?.includes('Screen Recording') && <OpenSettings pane="screen" />}
      <h3>At the table</h3>
      <ul class="plain people">
        {players.map((p) => {
          const d = describe(p, snap.online.includes(p.id), game.id)
          const linked = p.link?.game === game.id && d.tone !== 'away'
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
                {linked ? ` · ${coveredRules(ruleset, p.link!).length} of ${total} automatic rules` : ' Report theirs by hand.'}
              </small>
            </li>
          )
        })}
      </ul>
      <p class="muted">Rules marked ⚡ fire by themselves for connected players. Table events such as a boss kill need only one of you connected.</p>
      {fired.length > 0 && (
        <>
          <h3>Fired automatically</h3>
          <ul class="plain fired">
            {fired.map((e) => (
              <li class="row" key={e.seq}>
                <span class="grow">{e.undone ? <s>{logLine(e, players)}</s> : logLine(e, players)}</span>
                {!e.undone && <button onClick={() => act({ type: 'undo', seq: e.seq })}>Undo</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function YourGame({ game, ruleset, players, meId }: { game: Integration; ruleset: Ruleset; players: Player[]; meId: string }) {
  const [config, change] = useConfig()
  if (!detectApi)
    return <p class="notice">To have rules fire by themselves, open GGOverlay as the desktop app on the computer you play {game.name} on.</p>
  const connected = config.game === game.id
  const rules = automaticRules(ruleset)
  const needs = (kind: 'screen' | 'run-host') => rules.some((r) => eventOf(game.id, r.event)!.needs === kind)
  return (
    <section class="your-game">
      {connected ? (
        <button onClick={() => change({ game: '' })}>Disconnect {game.name}</button>
      ) : (
        <button class="primary" onClick={() => change({ game: game.id })}>Connect {game.name}</button>
      )}
      <p class="muted">
        {game.id === 'were-all-in'
          ? "Reads the game's window and log on this computer, on Windows. Pictures are never saved or sent; only the rule that fired, whether you are connected and your name in the game are shared."
          : connected
          ? "Reads the game's own log and save on this computer. Only the rule that fired, whether you are connected and your name in the game are shared."
          : 'Everyone connects their own game, on their own computer. Each computer only reports what happens to its player.'}
      </p>
      {connected && desktop?.platform === 'darwin' && needs('screen') && (
        <label class="check">
          <input type="checkbox" checked={config.screen} onChange={(e) => change({ screen: e.currentTarget.checked })} />
          <span>Also read my HP from the game window (experimental). Pictures are never saved or sent.</span>
        </label>
      )}
      {/* Once the teammate connects as well, this happens by itself. */}
      {connected && players.length === 2 && !coversMate(game.id, false, players, meId) && needs('run-host') && (
        <label class="check">
          <input type="checkbox" checked={config.mates} onChange={(e) => change({ mates: e.currentTarget.checked })} />
          <span>I host the co-op run: also report what only my computer can see about my teammate</span>
        </label>
      )}
      <details>
        <summary>
          {rules.length} of {ruleset.rules.length} rules are automatic
        </summary>
        <ul class="plain">{rules.map((r) => <li>⚡ {r.trigger}</li>)}</ul>
      </details>
    </section>
  )
}
