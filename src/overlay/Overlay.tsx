import { useEffect, useRef, useState } from 'preact/hooks'
import { describeSips, drinksFromSips } from '../core/format'
import type { GameEvent, Rule } from '../core/types'
import { prettyCode } from '../net/crypto'
import { act, updateSettings, useApp, useNewEvents } from '../app/controller'
import { desktop } from '../app/desktop'
import { chime } from '../app/fx'
import { Board, playerColor, RULE_KIND, Timer } from '../app/screens/Board'
import { status, useSecondTick } from '../app/screens/Game'

type Mode = 'locked' | 'unlocked' | 'palette'

/** The in-game HUD. Locked, it ignores the mouse so clicks go to the game. */
export function Overlay() {
  const app = useApp()
  const [mode, setMode] = useState<Mode>('locked')
  const [toasts, setToasts] = useState<GameEvent[]>([])
  const [mine, setMine] = useState<{ sips: number; message: string; seq: number } | null>(null)
  const snap = app.view?.snap
  const s = app.settings
  useSecondTick()

  const go = (next: Mode) => {
    setMode(next)
    desktop?.setInteractive(next !== 'locked')
  }
  useEffect(
    () =>
      desktop?.onCommand((cmd) => {
        if (cmd === 'passive') go('locked')
        else if (cmd === 'palette') go('palette')
        else go('unlocked')
      }),
    [],
  )

  useNewEvents(snap?.game.log, (e) => {
    const sips = e.sips[app.meId]
    // My own penalties get the big splash; other people's get a small notice.
    if (!sips || e.kind === 'finish') {
      setToasts((t) => [...t, e].slice(-3))
      setTimeout(() => setToasts((t) => t.filter((x) => x.seq !== e.seq)), 7000)
    } else {
      setMine({ sips, message: e.message, seq: e.seq })
      if (s.sound) chime()
      setTimeout(() => setMine((m) => (m?.seq === e.seq ? null : m)), 5000)
    }
  })

  // Drag the panel by its header while unlocked; position is kept relative to the chosen corner.
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const right = s.corner.endsWith('r')
  const bottom = s.corner.startsWith('b')
  const position = {
    [right ? 'right' : 'left']: `${s.offsetX}px`,
    [bottom ? 'bottom' : 'top']: `${s.offsetY}px`,
    transformOrigin: `${bottom ? 'bottom' : 'top'} ${right ? 'right' : 'left'}`,
    transform: `scale(${s.scale})`,
  }

  return (
    <div class={`hud ${mode}`} style={{ '--accent': s.accent }} onClick={(e) => e.target === e.currentTarget && go('locked')}>
      <div class={`panel ${bottom ? 'bottom' : ''}`} style={{ ...position, opacity: mode === 'locked' ? s.opacity : 1 }}>
        <header
          onPointerDown={(e) => {
            if (mode === 'locked') return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, ox: s.offsetX, oy: s.offsetY }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            updateSettings({
              offsetX: Math.max(0, d.ox + (e.clientX - d.x) * (right ? -1 : 1)),
              offsetY: Math.max(0, d.oy + (e.clientY - d.y) * (bottom ? -1 : 1)),
            })
          }}
          onPointerUp={() => (drag.current = null)}
        >
          <b>🍺 {app.code ? prettyCode(app.code) : 'GGOverlay'}</b>
          <Timer app={app} />
        </header>
        {!snap && <p class="muted">{app.code ? status(app).text : 'Host or join a game in the main window.'}</p>}
        {snap && status(app).bad && <p class="status bad">{status(app).text}</p>}

        {snap && mode === 'locked' && (
          <ul class="scores">
            {snap.game.players.map((p) => (
              <li key={p.id} style={{ '--who': playerColor(p.id) }}>
                <span>{p.name}</span>
                <b>{drinksFromSips(p.sips)}</b>
              </li>
            ))}
          </ul>
        )}
        {snap && mode === 'locked' && !s.compact && (
          <ul class="keys">
            {snap.game.ruleset.rules.map((r) => <li>{RULE_KIND[r.type].icon} {r.trigger}</li>)}
          </ul>
        )}
        {snap && mode === 'unlocked' && (
          <>
            <Board app={app} compact />
            <div class="row">
              <button onClick={() => act({ type: 'finish' })}>🏁 Finish drink</button>
              <button class="primary" onClick={() => go('locked')}>Lock</button>
            </div>
          </>
        )}
        {snap && mode === 'palette' && <Palette rules={snap.game.ruleset.rules} players={snap.game.players} close={() => go('locked')} />}
      </div>

      <div class={`feed ${bottom ? 'top' : ''}`}>
        {toasts.map((t) => <div key={t.seq} class="toast">{t.message}</div>)}
      </div>
      {mine && (
        <div class="splash" key={mine.seq}>
          <strong>{describeSips(mine.sips)}</strong>
          <span>{mine.message}</span>
        </div>
      )}
    </div>
  )
}

/** Keyboard-only rule picker: a number for the rule, a number for the player. */
function Palette({ rules, players, close }: { rules: Rule[]; players: { id: string; name: string }[]; close: () => void }) {
  const [rule, setRule] = useState<Rule | null>(null)
  const keys = '123456789abcdefghijklmnop'
  const items = rule ? players.map((p) => ({ key: p.id, label: p.name })) : rules.map((r) => ({ key: r.id, label: `${RULE_KIND[r.type].icon} ${r.trigger}` }))

  const choose = (i: number) => {
    if (rule) {
      if (!players[i]) return
      act({ type: 'trigger', ruleId: rule.id, targetId: players[i].id })
      return close()
    }
    const r = rules[i]
    if (!r) return
    if (r.type === 'one' || r.type === 'others') setRule(r)
    else {
      act({ type: 'trigger', ruleId: r.id })
      close()
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') return rule ? setRule(null) : close()
      const i = keys.indexOf(e.key.toLowerCase())
      if (i >= 0) choose(i)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  return (
    <>
      <p class="prompt">{rule ? (rule.type === 'one' ? 'Who drinks?' : 'Who is spared?') : 'What happened?'} <small>Esc to go back</small></p>
      <ul class="palette">
        {items.map((item, i) => (
          <li key={item.key}>
            <button onClick={() => choose(i)}>
              <kbd>{keys[i]}</kbd> {item.label}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
