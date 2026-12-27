import { useEffect, useRef, useState } from 'preact/hooks'
import { drinksFromSips, headline } from '../core/format'
import { useAnnouncements } from '../app/announce'
import type { GameEvent, Rule } from '../core/types'
import { isAutomatic } from '../core/integrations'
import { prettyCode } from '../net/crypto'
import { act, updateSettings, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { chime } from '../app/fx'
import { Board, playerColor, RULE_KIND, Timer } from '../app/screens/Board'
import { status, useSecondTick } from '../app/screens/Game'
import { ClipGrid } from '../app/screens/Soundboard'
import { ControlPanel } from './ControlPanel'
import { DrinkCams } from '../cams/DrinkCams'
import { spotify } from '../spotify/api'
import { SpotifyPanel } from '../spotify/SpotifyPanel'

const SIDE_WIDTH = 320

/** hover: woken by the mouse. unlocked and palette: opened with a hotkey. */
type Mode = 'locked' | 'hover' | 'unlocked' | 'palette'

/** The in-game HUD. Locked, it ignores the mouse so clicks go to the game. */
export function Overlay() {
  const app = useApp()
  const [mode, setMode] = useState<Mode>('locked')
  const snap = app.view?.snap
  const s = app.settings
  const [control, setControl] = useState(false)
  /** Which box is open beside the panel. */
  const [side, setSide] = useState<'' | 'sounds' | 'spotify'>('')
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

  const { events, dismiss } = useAnnouncements(snap?.game.log, (e) => {
    if (s.sound && e.kind !== 'finish') chime()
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
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
  // Never let the panel hang off the screen, however the offsets were saved.
  const maxOffsetX = Math.max(0, innerWidth - s.width * s.scale)
  const offsetX = clamp(s.offsetX, 0, maxOffsetX)
  const position = {
    [right ? 'right' : 'left']: `${offsetX}px`,
    [bottom ? 'bottom' : 'top']: `${s.offsetY}px`,
    transformOrigin: `${bottom ? 'bottom' : 'top'} ${right ? 'right' : 'left'}`,
    transform: `scale(${s.scale})`,
  }

  // The soundboard opens toward the middle of the screen, where there is room for it.
  const panelLeft = right ? innerWidth - offsetX - s.width * s.scale : offsetX
  const panelRight = panelLeft + s.width * s.scale
  const onLeftHalf = (panelLeft + panelRight) / 2 < innerWidth / 2
  const sideLeft = clamp(onLeftHalf ? panelRight + 8 : panelLeft - 8 - SIDE_WIDTH, 8, Math.max(8, innerWidth - SIDE_WIDTH - 8))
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
        // No text selection or drag-and-drop: macOS switches desktops when one nears the screen edge.
        e.preventDefault()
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
    const { offsetY } = s
    return (dx, dy) =>
      updateSettings({
        offsetX: clamp(offsetX + dx * (right ? -1 : 1), 0, maxOffsetX),
        offsetY: clamp(offsetY + dy * (bottom ? -1 : 1), 0, innerHeight - 60),
      })
  })
  const resize = grip((panel) => {
    const width = s.width
    const height = panel.offsetHeight
    return (dx, dy) =>
      updateSettings({
        width: clamp(Math.round(width + (dx / s.scale) * (right ? -1 : 1)), 220, Math.min(640, Math.floor((innerWidth - offsetX) / s.scale))),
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
            <button class={side === 'sounds' ? 'primary' : ''} aria-label="Soundboard" aria-expanded={side === 'sounds'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSide(side === 'sounds' ? '' : 'sounds')}>
              🔊
            </button>
          )}
          {spotify && awake && (
            <button class={side === 'spotify' ? 'primary' : ''} aria-label="Spotify" aria-expanded={side === 'spotify'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSide(side === 'spotify' ? '' : 'spotify')}>
              🎵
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

      {awake && side && (
        <div
          class="panel side"
          data-hit
          style={{ left: `${sideLeft}px`, [bottom ? 'bottom' : 'top']: `${s.offsetY}px`, maxHeight: `${Math.max(160, innerHeight - s.offsetY - 8)}px` }}
        >
          {side === 'sounds' ? <ClipGrid /> : <SpotifyPanel />}
        </div>
      )}

      {snap && mode === 'unlocked' && control && <ControlPanel app={app} close={() => setControl(false)} />}

      <DrinkCams />

      {events.length > 0 && (
        <div class="splash">
          {events.map((e) => (
            <div key={e.seq} class={e.sips[app.meId] ? 'mine' : 'other'} data-hit>
              <strong>{headline(e, snap!.game.players, app.meId)}</strong>
              <span>{e.message}</span>
              {awake && (
                <p class="row">
                  {undoable(e) && <button onClick={() => undo(e.seq)}>Undo</button>}
                  <button class="primary" onClick={() => dismiss(e.seq)}>Got it</button>
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Keyboard rule picker. A number picks the rule then the player; Shift+number picks the player first.
 */
function Palette({ rules, players, close }: { rules: Rule[]; players: { id: string; name: string }[]; close: () => void }) {
  const [rule, setRule] = useState<Rule | null>(null)
  const [who, setWho] = useState('')
  const keys = '123456789abcdefghijklmnop'
  const items = rule ? players.map((p) => ({ key: p.id, label: p.name })) : rules.map((r) => ({ key: r.id, label: `${RULE_KIND[r.type].icon} ${r.trigger}` }))

  const fire = (ruleId: string, targetId?: string) => {
    act({ type: 'trigger', ruleId, targetId })
    close()
  }
  const pick = (i: number) => players[i] && setWho(who === players[i].id ? '' : players[i].id)
  const choose = (i: number) => {
    if (rule) return players[i] && fire(rule.id, players[i].id)
    const r = rules[i]
    if (!r) return
    if (r.type === 'all' || r.type === 'pace') fire(r.id)
    else if (who) fire(r.id, who)
    else setRule(r)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') return rule ? setRule(null) : who ? setWho('') : close()
      // Shift changes the typed character, so read the physical digit key.
      const digit = e.shiftKey && /^(Digit|Numpad)[1-9]$/.test(e.code) ? Number(e.code.at(-1)) - 1 : -1
      if (digit >= 0 && !rule) return void pick(digit)
      const i = keys.indexOf(e.key.toLowerCase())
      if (i >= 0) choose(i)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  return (
    <>
      {!rule && (
        <ul class="who">
          {players.map((p, i) => (
            <li key={p.id}>
              <button class={who === p.id ? 'primary' : ''} aria-pressed={who === p.id} onClick={() => pick(i)}>
                {i < 9 && <kbd>⇧{i + 1}</kbd>} {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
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
