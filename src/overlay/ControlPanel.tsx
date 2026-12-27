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

const TABS = { connections: '🔌 Connections', overlay: '🖥️ Overlay', game: 'ℹ️ Game', me: '👤 Me' }
type Tab = keyof typeof TABS

/** The settings and information of the app window, drawn over the game. */
export function ControlPanel({ app, close }: { app: AppState; close: () => void }) {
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
        {tab === 'overlay' && <OverlaySettings settings={app.settings} change={updateSettings} />}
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
