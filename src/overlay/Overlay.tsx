import { useEffect, useRef, useState } from 'preact/hooks'
import { describeSips, drinksFromSips } from '../core/format'
import type { GameEvent, Rule } from '../core/types'
import { isAutomatic } from '../core/integrations'
import { prettyCode } from '../net/crypto'
import { act, updateSettings, useApp, useNewEvents } from '../app/controller'
import { desktop } from '../app/desktop'
import { chime } from '../app/fx'
import { Board, playerColor, RULE_KIND, Timer } from '../app/screens/Board'
import { status, useSecondTick } from '../app/screens/Game'
import { ClipGrid } from '../app/screens/Soundboard'
import { ControlPanel } from './ControlPanel'

/** hover: woken by the mouse. unlocked and palette: opened with a hotkey. */
type Mode = 'locked' | 'hover' | 'unlocked' | 'palette'

/** The in-game HUD. Locked, it ignores the mouse so clicks go to the game. */
export function Overlay() {
  const app = useApp()
  const [mode, setMode] = useState<Mode>('locked')
  const [toasts, setToasts] = useState<GameEvent[]>([])
  const [mine, setMine] = useState<{ sips: number; message: string; seq: number } | null>(null)
  const snap = app.view?.snap
  const s = app.settings
  const [sounds, setSounds] = useState(false)
  const [control, setControl] = useState(false)
  useSecondTick()

  const awake = mode !== 'locked'
  const go = (next: Mode) => {
    setMode(next)
    desktop?.setInteractive(next !== 'locked')
  }
  useEffect(
    () =>
      desktop?.onCommand((cmd) => {
        // The main process already handles the mouse for these two.
        if (cmd === 'hover') setMode((m) => (m === 'locked' ? 'hover' : m))
        else if (cmd === 'passive') setMode('locked')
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

  // Tell the main process where the boxes are whenever they move.
  const sent = useRef('')
  const report = () => {
    const rects = [...document.querySelectorAll('[data-hit]')].map((el) => {
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
    })
    const areas = { rects, wiggle: s.wiggle, hold: !!dragging.current }
    const json = JSON.stringify(areas)
    if (json !== sent.current) desktop?.setHitAreas(areas)
    sent.current = json
  }
  useEffect(report)
  const recent = snap?.game.log.slice(-3).reverse() ?? []
  const undo = (seq: number) => act({ type: 'undo', seq })
  const undoable = (e: GameEvent) => !e.undone && Object.keys(e.sips).length > 0 && !snap?.game.log.find((x) => x.seq === e.seq)?.undone

  // Offsets are measured from the chosen corner, so the drag direction depends on which one it is.
  const right = s.corner.endsWith('r')
  const bottom = s.corner.startsWith('b')
  const position = {
    [right ? 'right' : 'left']: `${s.offsetX}px`,
    [bottom ? 'bottom' : 'top']: `${s.offsetY}px`,
    transformOrigin: `${bottom ? 'bottom' : 'top'} ${right ? 'right' : 'left'}`,
    transform: `scale(${s.scale})`,
  }

  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
  const dragging = useRef<((dx: number, dy: number) => void) | null>(null)
  const start = useRef({ x: 0, y: 0 })
  /** Pointer handlers for a grip; `begin` captures the starting values and returns what a movement does. */
  const grip = (begin: (panel: HTMLElement) => (dx: number, dy: number) => void) => {
    const end = () => {
      dragging.current = null
      report()
    }
    return {
      onPointerDown(e: PointerEvent) {
        const el = e.currentTarget as HTMLElement
        el.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, y: e.clientY }
        dragging.current = begin(el.closest('.panel') as HTMLElement)
        report()
      },
      onPointerMove: (e: PointerEvent) => dragging.current?.(e.clientX - start.current.x, e.clientY - start.current.y),
      onPointerUp: end,
      onPointerCancel: end,
    }
  }
  const move = grip(() => {
    const { offsetX, offsetY } = s
    return (dx, dy) =>
      updateSettings({
        offsetX: clamp(offsetX + dx * (right ? -1 : 1), 0, innerWidth - 80),
        offsetY: clamp(offsetY + dy * (bottom ? -1 : 1), 0, innerHeight - 60),
      })
  })
  const resize = grip((panel) => {
    const width = s.width
    const height = panel.offsetHeight
    return (dx, dy) =>
      updateSettings({
        width: clamp(Math.round(width + (dx / s.scale) * (right ? -1 : 1)), 220, 640),
        height: clamp(Math.round(height + (dy / s.scale) * (bottom ? -1 : 1)), 140, Math.round((innerHeight - 40) / s.scale)),
      })
  })

  return (
    <div class={`hud ${mode}`} style={{ '--accent': s.accent }} onClick={(e) => e.target === e.currentTarget && go('locked')}>
      <div class={`panel ${bottom ? 'bottom' : ''}`} data-hit style={{ ...position, width: `${s.width}px`, maxHeight: `${Math.max(160, (innerHeight - s.offsetY - 8) / s.scale)}px`, height: s.height && awake ? `${s.height}px` : undefined, opacity: mode === 'locked' ? s.opacity : 1 }}>
        {awake && <div class="handle" title="Drag to move" {...move} />}
        <div class="body">
        <header>
          <b>🍺 {app.code ? prettyCode(app.code) : 'GGOverlay'}</b>
          <Timer app={app} />
          {snap && awake && (
            <button class={sounds ? 'primary' : ''} aria-label="Soundboard" aria-expanded={sounds} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSounds(!sounds)}>
              🔊
            </button>
          )}
        </header>
        {snap && awake && (
          <button
            class={control ? 'primary' : ''}
            aria-expanded={control}
            onClick={() => {
              // Hovering never takes the keyboard; the settings need it, so unlock first.
              if (!control) go('unlocked')
              setControl(!control)
            }}
          >
            ⚙️ Settings{snap.game.ruleset.game && ' & connections'}
          </button>
        )}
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
            {snap.game.ruleset.rules.map((r) => <li>{RULE_KIND[r.type].icon} {r.trigger}{isAutomatic(r, snap.game.ruleset) && ' ⚡'}</li>)}
          </ul>
        )}
        {snap && (mode === 'unlocked' || mode === 'hover') && (
          <>
            <Board app={app} compact />
            <div class="row">
              <button onClick={() => act({ type: 'finish' })}>🏁 Finish drink</button>
              <button class="primary" onClick={() => go('locked')}>Lock</button>
              <button onClick={() => desktop?.setOverlay(false)}>Hide overlay</button>
            </div>
            <ul class="recent">
              {recent.map((e) => (
                <li key={e.seq} class={e.undone ? 'undone' : ''}>
                  <span>{e.message}</span>
                  {undoable(e) && <button onClick={() => undo(e.seq)}>Undo</button>}
                </li>
              ))}
            </ul>
          </>
        )}
        {snap && mode === 'palette' && <Palette rules={snap.game.ruleset.rules} players={snap.game.players} close={() => go('locked')} />}
        </div>
        {awake && <div class={`resize ${bottom ? 'n' : 's'}${right ? 'w' : 'e'}`} title="Drag to resize" {...resize} />}
      </div>

      {snap && awake && sounds && (
        <div
          class="panel side"
          data-hit
          style={{ [right ? 'right' : 'left']: `${s.offsetX + s.width * s.scale + 8}px`, [bottom ? 'bottom' : 'top']: `${s.offsetY}px` }}
        >
          <ClipGrid />
        </div>
      )}

      {snap && mode === 'unlocked' && control && <ControlPanel app={app} close={() => setControl(false)} />}

      <div class={`feed ${bottom ? 'top' : ''}`}>
        {toasts.map((t) => (
          <div key={t.seq} class="toast" data-hit>
            <span>{t.message}</span>
            {awake && undoable(t) && <button onClick={() => undo(t.seq)}>Undo</button>}
            {awake && <button class="ghost" aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.seq !== t.seq))}>✕</button>}
          </div>
        ))}
      </div>
      {mine && (
        <div class="splash" key={mine.seq}>
          <div data-hit>
            <strong>{describeSips(mine.sips)}</strong>
            <span>{mine.message}</span>
            {awake && <button class="primary" onClick={() => setMine(null)}>Got it</button>}
          </div>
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
