import { useEffect, useState } from 'preact/hooks'
import { useWaiting, WaitingList } from '../Waiting'
import { describeSips, headline, logLine, reason } from '../../core/format'
import { useAnnouncements } from '../announce'
import { meets } from '../../core/meetings'
import { encodeRuleset } from '../../core/share'
import { prettyCode } from '../../net/crypto'
import { act, leave, takeOver, useApp, type AppState } from '../controller'
import { desktop } from '../desktop'
import { buzz, chime } from '../fx'
import { webBase } from '../links'
import { builtIn } from '../sources'
import { loadLibrary, loadProfile, saveToLibrary } from '../store'
import { CopyButton, Qr, Sheet } from '../ui'
import { Board, Timer } from './Board'
import type { Draft } from './Editor'
import { ClipCard } from '../../clips/ClipControls'
import { ConnectionsStrip } from '../../detect/Connections'
import { JamBox } from '../../spotify/Jam'
import { Modifier, Strengths } from './Modifier'
import { SettingsScreen } from '../../settings/SettingsScreen'
import { Soundboard } from './Soundboard'

const HOST_LOST_MS = 20_000

export function status(app: AppState): { text: string; bad: boolean } {
  const v = app.view
  if (!v || v.relays.connected === 0) return { text: 'Connecting…', bad: true }
  if (!v.snap) return { text: v.hostSilentMs > 8000 ? 'No answer yet. Check the code and that the host is open.' : 'Looking for the host…', bad: true }
  if (!v.isHost && v.hostSilentMs > HOST_LOST_MS) return { text: 'Lost the host', bad: true }
  if (v.problem) return { text: v.problem, bad: true }
  if (v.pending) return { text: 'Sending…', bad: false }
  return { text: v.isHost ? 'Hosting' : 'Connected', bad: false }
}

export function useSecondTick() {
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
}

/** Phones dim and sleep mid-game otherwise, which would stall a phone host. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    const request = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {})
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}

export function Game({ edit, library }: { edit: (d: Draft) => void; library: () => void }) {
  const app = useApp()
  const [sheet, setSheet] = useState<'' | 'invite' | 'me' | 'rules' | 'settings' | 'leave' | 'sounds' | 'jam'>('')
  const [overlayOn, setOverlayOn] = useState(false)
  const snap = app.view?.snap
  useSecondTick()
  useWakeLock()
  useEffect(() => {
    void desktop?.overlayVisible().then(setOverlayOn)
    // It can also be closed from the tray or from the overlay itself.
    return desktop?.onOverlayChange(setOverlayOn)
  }, [])

  const { events, dismiss } = useAnnouncements(snap?.game.log, (event) => {
    if (app.settings.sound && event.kind !== 'finish') chime()
    if (app.meId in event.sips && event.kind !== 'finish') buzz()
  })
  const waiting = useWaiting()
  // My own penalty takes over the screen; everyone else's is a banner.
  const alert = events.filter((e) => app.meId in e.sips && e.kind !== 'finish').at(-1)

  const s = status(app)
  const me = snap?.game.players.find((p) => p.id === app.meId)
  const invite = `${webBase()}#join=${app.code}`
  const remote = `${invite}&p=${app.meId}&n=${encodeURIComponent(me?.name ?? '')}`
  const hostLost = app.view && !app.view.isHost && snap && app.view.hostSilentMs > HOST_LOST_MS
  const toggleOverlay = () => {
    desktop!.setOverlay(!overlayOn)
  }

  return (
    <div class="page game">
      <header class="bar">
        <button class="code-chip" onClick={() => setSheet('invite')}>
          {prettyCode(app.code)} <small>Invite</small>
        </button>
        <div class="grow">
          <Timer app={app} />
          <div class={`status ${s.bad ? 'bad' : ''}`} role="status">
            {s.text} · {app.view?.relays.connected ?? 0}/{app.view?.relays.total ?? 0} relays
          </div>
          {app.view?.versionNote && <div class="status bad">{app.view.versionNote}</div>}
        </div>
        <button onClick={() => setSheet('leave')}>Leave</button>
      </header>

      {hostLost && (
        <div class="card warn">
          <p>The host has gone quiet. Scores are safe on this device.</p>
          <button class="primary" onClick={takeOver}>Take over as host</button>
        </div>
      )}

      {snap ? (
        <>
          <h2 class="set-name">{snap.game.ruleset.name}</h2>
          <ConnectionsStrip app={app} />
          <ClipCard />
          {snap.game.jam && (
            <div class="card">
              <JamBox />
            </div>
          )}
          <Board app={app} />
          {waiting.length > 0 && (
            <section class="card" aria-label="Drinks waiting">
              <h3>⏳ Drinks waiting</h3>
              <WaitingList />
            </section>
          )}
          <div class="row actions">
            <button onClick={() => act({ type: 'finish' })}>🏁 Finish my drink</button>
            {meets(snap.game.ruleset) && !snap.game.meeting && <button onClick={() => act({ type: 'meet' })}>🔔 Meeting</button>}
            {snap.game.ruleset.pace && !snap.game.meeting && <button onClick={() => act({ type: 'pause' })}>{snap.game.pausedAt === undefined ? '⏸ Pause' : '▶️ Resume clock'}</button>}
            <button onClick={() => setSheet('sounds')}>🔊 Sounds</button>
            <button onClick={() => setSheet('jam')}>🎵 Jam</button>
            <button onClick={() => setSheet('me')}>👤 Me</button>
            <button onClick={() => setSheet('rules')}>📚 Rules</button>
            {desktop && <button class={overlayOn ? 'primary' : ''} onClick={toggleOverlay}>🖥️ Overlay {overlayOn ? 'on' : 'off'}</button>}
            <button aria-label="Settings" onClick={() => setSheet('settings')}>⚙️</button>
          </div>
          <ul class="log">
            {[...snap.game.log].reverse().map((e) => (
              <li key={e.seq} class={e.undone ? 'undone' : ''}>
                <span>{logLine(e, snap.game.players)}</span>
                {!e.undone && Object.keys(e.sips).length > 0 && (
                  <button class="ghost" onClick={() => act({ type: 'undo', seq: e.seq })}>Undo</button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div class="card center">
          <div class="spinner" />
          <p>{s.text}</p>
        </div>
      )}

      {/* These would cover the top of a meeting. */}
      {!alert && !snap?.game.meeting && events.length > 0 && (
        <div class="announce">
          {events.map((e) => (
            <div key={e.seq} class="toast" role="alert">
              <span class="grow">
                <strong>{headline(e, snap!.game.players, app.meId)}</strong>
                {reason(e, app.meId)}
              </span>
              {Object.keys(e.sips).length > 0 && <button onClick={() => (act({ type: 'undo', seq: e.seq }), dismiss(e.seq))}>Undo</button>}
              <button class="ghost" aria-label="Dismiss" onClick={() => dismiss(e.seq)}>✕</button>
            </div>
          ))}
        </div>
      )}
      {alert && (
        <button class="alert" onClick={() => dismiss(alert.seq)}>
          {alert.kind !== 'glass' && <span>You drink</span>}
          <strong>{alert.kind === 'glass' ? headline(alert, snap!.game.players, app.meId) : describeSips(alert.sips[app.meId])}</strong>
          <span>{reason(alert, app.meId)}</span>
          <small>Tap to dismiss</small>
        </button>
      )}

      {sheet === 'invite' && (
        <Sheet title="Invite" onClose={() => setSheet('')}>
          <p class="big-code">{prettyCode(app.code)}</p>
          <Qr text={invite} />
          <div class="row">
            <CopyButton text={invite} label="Copy invite link" />
            <CopyButton text={prettyCode(app.code)} label="Copy code" />
          </div>
          <details>
            <summary>Use my phone as a remote</summary>
            <p class="muted">Scan with your own phone to control <b>{me?.name}</b> without leaving your game.</p>
            <Qr text={remote} />
            <CopyButton text={remote} label="Copy remote link" />
          </details>
        </Sheet>
      )}
      {sheet === 'sounds' && (
        <Sheet title="Sounds" onClose={() => setSheet('')}>
          <Soundboard />
        </Sheet>
      )}
      {sheet === 'jam' && (
        <Sheet title="Spotify Jam" onClose={() => setSheet('')}>
          <JamBox />
        </Sheet>
      )}
      {sheet === 'me' && me && <MeSheet name={me.name} modifier={me.modifier} own={me.own} close={() => setSheet('')} />}
      {sheet === 'rules' && snap && (
        <Sheet title="Rules" onClose={() => setSheet('')}>
          <div class="row">
            <button onClick={() => (saveToLibrary(snap.game.ruleset), setSheet(''))}>Save to my library</button>
            <ShareRules app={app} />
          </div>
          {app.view?.isHost ? (
            <>
              <button onClick={() => (setSheet(''), edit({ ruleset: snap.game.ruleset, live: true }))}>✏️ Edit rules in play</button>
              <label>
                Switch ruleset
                <select
                  value=""
                  onChange={(e) => {
                    const all = [...loadLibrary().map((x) => x.ruleset), ...builtIn]
                    act({ type: 'ruleset', ruleset: all[Number(e.currentTarget.value)] })
                    setSheet('')
                  }}
                >
                  <option value="" disabled>Choose…</option>
                  {[...loadLibrary().map((x) => x.ruleset), ...builtIn].map((r, i) => <option value={i}>{r.name}</option>)}
                </select>
              </label>
              <button onClick={library}>Get more rulesets</button>
              <button onClick={() => (act({ type: 'reset' }), setSheet(''))}>Reset all counts</button>
              <Strengths app={app} />
              <h3>Remove players who have left</h3>
              <ul class="plain">
                {snap.game.players.filter((p) => !snap.online.includes(p.id)).map((p) => (
                  <li class="row">
                    <span class="grow">{p.name}</span>
                    <button onClick={() => act({ type: 'remove', playerId: p.id })}>Remove</button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p class="muted">Only the host can change the rules in play.</p>
          )}
        </Sheet>
      )}
      {sheet === 'settings' && (
        <Sheet title="Settings" onClose={() => setSheet('')}>
          <SettingsScreen />
        </Sheet>
      )}
      {sheet === 'leave' && (
        <Sheet title="Leave game?" onClose={() => setSheet('')}>
          {app.view?.isHost ? (
            <>
              <p>If you just step away, someone else can take over and you can resume later.</p>
              <button class="primary" onClick={() => void leave()}>Step away</button>
              <button class="danger" onClick={() => void leave(true)}>End game for everyone</button>
            </>
          ) : (
            <button class="primary" onClick={() => void leave()}>Leave</button>
          )}
          {desktop && <button onClick={() => desktop!.quit()}>Quit GGOverlay</button>}
        </Sheet>
      )}
    </div>
  )
}

function ShareRules({ app }: { app: AppState }) {
  const [link, setLink] = useState('')
  const ruleset = app.view!.snap!.game.ruleset
  useEffect(() => void encodeRuleset(ruleset).then((h) => setLink(`${webBase()}#r=${h}`)), [ruleset])
  return <CopyButton text={link} label="Copy share link" />
}

function MeSheet({ name, modifier, own, close }: { name: string; modifier: number; own?: number; close: () => void }) {
  const [draft, setDraft] = useState({ name, modifier: own ?? modifier })
  return (
    <Sheet title="Me" onClose={close}>
      <label>
        Name
        <input value={draft.name} maxLength={24} onInput={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
      </label>
      <Modifier locked={own !== undefined} value={own === undefined ? draft.modifier : modifier} onChange={(m) => setDraft({ ...draft, modifier: m })} />
      <button class="primary" disabled={!draft.name.trim()} onClick={() => (act({ type: 'profile', ...draft, name: draft.name.trim() || loadProfile().name }), close())}>
        Save
      </button>
    </Sheet>
  )
}
