import { useState } from 'preact/hooks'
import { describeSips } from '../core/format'
import { prettyCode } from '../net/crypto'
import { act, updateSettings, type AppState } from '../app/controller'
import { webBase } from '../app/links'
import { RULE_KIND } from '../app/screens/Board'
import { status } from '../app/screens/Game'
import { Modifier } from '../app/screens/Modifier'
import { OverlaySettings } from '../app/screens/OverlaySettings'
import { CopyButton, Qr } from '../app/ui'
import { Connections } from '../detect/Connections'
import { integration } from '../core/integrations'
import { designFor, moved, placement, reset } from './layout'
import { defaults } from '../app/store'

const TABS = { connections: '🔌 Connections', overlay: '🖥️ Overlay', game: 'ℹ️ Game', me: '👤 Me' }
type Tab = keyof typeof TABS

/** The settings and information of the app window, drawn over the game. */
export function ControlPanel({ app, close, arrange }: { app: AppState; close: () => void; arrange: () => void }) {
  const [chosen, setTab] = useState<Tab | ''>('')
  const snap = app.view?.snap
  const automatic = !!snap?.game.ruleset.game
  const tabs = (Object.keys(TABS) as Tab[]).filter((id) => automatic || id !== 'connections')
  const tab = chosen && tabs.includes(chosen) ? chosen : tabs[0]
  const me = snap?.game.players.find((p) => p.id === app.meId)
  const invite = `${webBase()}#join=${app.code}`
  if (!snap) return null
  return (
    <div class="panel control" data-hit role="dialog" aria-label="GGOverlay settings">
      <header>
        <b>GGOverlay</b>
        <button class="ghost" aria-label="Close settings" onClick={close}>✕</button>
      </header>
      <nav class="tabs">
        {tabs.map((id) => (
          <button class={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{TABS[id]}</button>
        ))}
      </nav>
      <div class="body">
        {tab === 'connections' && <Connections app={app} />}
        {tab === 'overlay' && <Layout app={app} game={snap.game.ruleset.game} arrange={arrange} />}
        {tab === 'game' && (
          <>
            <p class="big-code">{prettyCode(app.code)}</p>
            <p class="muted center-text">
              {status(app).text} · {app.view!.relays.connected}/{app.view!.relays.total} relays
            </p>
            <Qr text={invite} />
            <div class="row">
              <CopyButton text={invite} label="Copy invite link" />
              <CopyButton text={prettyCode(app.code)} label="Copy code" />
            </div>
            <h3>{snap.game.ruleset.name}</h3>
            <ul class="plain">
              {snap.game.ruleset.rules.map((r) => (
                <li class="row">
                  <span class="grow">{RULE_KIND[r.type].icon} {r.trigger}</span>
                  <small>{describeSips(r.sips)}</small>
                </li>
              ))}
            </ul>
            <h3>Recent</h3>
            <ul class="recent">
              {[...snap.game.log].reverse().map((e) => (
                <li key={e.seq} class={e.undone ? 'undone' : ''}>
                  <span>{e.message}</span>
                  {!e.undone && Object.keys(e.sips).length > 0 && <button onClick={() => act({ type: 'undo', seq: e.seq })}>Undo</button>}
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === 'me' && me && <Me key={me.id} name={me.name} modifier={me.modifier} />}
      </div>
    </div>
  )
}

/** The overlay settings for the layout in use, so a game's arrangement is changed, not the manual one. */
function Layout({ app, game, arrange }: { app: AppState; game: string | undefined; arrange: () => void }) {
  const view = { width: innerWidth, height: innerHeight }
  const shown = { ...app.settings, ...placement(app.settings, game, { x: 0, y: 0, ...view }, view) }
  const name = designFor(game) ? integration(game)!.name : 'manual rulesets'
  return (
    <>
      <p class="muted">
        Layout for <b>{name}</b>. Each game keeps its own.
      </p>
      <div class="row">
        <button class="primary" onClick={arrange}>Arrange on screen</button>
        <button onClick={() => updateSettings(reset(app.settings.layouts, game, defaults))}>Reset layout</button>
      </div>
      <OverlaySettings
        settings={shown}
        strip={!!shown.bar}
        change={(patch) => {
          const { corner, offsetX, offsetY, width, height, compact, ...rest } = patch
          const layout = Object.fromEntries(Object.entries({ corner, offsetX, offsetY, width, height, compact }).filter(([, v]) => v !== undefined))
          updateSettings({ ...rest, ...(Object.keys(layout).length && moved(app.settings.layouts, game, layout)) })
        }}
      />
    </>
  )
}

function Me({ name, modifier }: { name: string; modifier: number }) {
  const [draft, setDraft] = useState({ name, modifier })
  return (
    <>
      <label>
        Name
        <input value={draft.name} maxLength={24} onInput={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
      </label>
      <Modifier value={draft.modifier} onChange={(m) => setDraft({ ...draft, modifier: m })} />
      <button class="primary" disabled={!draft.name.trim()} onClick={() => act({ type: 'profile', name: draft.name.trim(), modifier: draft.modifier })}>
        Save
      </button>
    </>
  )
}
