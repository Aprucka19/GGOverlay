import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { drinksFromSips, headline } from '../core/format'
import { useAnnouncements } from '../app/announce'
import type { GameEvent, Rule } from '../core/types'
import { isAutomatic } from '../core/integrations'
import { prettyCode } from '../net/crypto'
import { act, undoSettings, updateSettings, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { anyDrag, clamp, onDragChange, useGrip } from '../app/grip'
import { Popups } from './Popups'
import { chime } from '../app/fx'
import { Board, playerColor, RULE_KIND, Timer } from '../app/screens/Board'
import { status, useSecondTick } from '../app/screens/Game'
import { ClipGrid } from '../app/screens/Soundboard'
import { ControlPanel } from './ControlPanel'
import { Arrange } from './Arrange'
import { BAR_HEIGHT, DEFAULT_NEWS, DEFAULT_VIDEOS, designFor, dragSpot, gameArea, moved, place, placement, reset, type Placement } from './layout'
import './sts2.css'
import { defaults } from '../app/store'
import { integration } from '../core/integrations'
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
  const game = snap?.game.ruleset.game
  const [arranging, setArranging] = useState(false)
  // The screen as the overlay window sees it; in a plain browser, the window itself.
  const [display, setDisplay] = useState({ x: 0, y: 0, width: innerWidth, height: innerHeight })
  useEffect(() => void desktop?.overlayDisplay().then((d) => d && setDisplay(d)), [])
  const view = { width: innerWidth, height: innerHeight }
  const spot = placement(app.settings, game, display, view)
  const s = { ...app.settings, ...spot }
  const area = gameArea(display, designFor(game)?.aspect ?? display.width / display.height)
  const arrange = (patch: Partial<Placement>) => updateSettings(moved(app.settings.layouts, game, patch))
  const [control, setControl] = useState(false)
  /** Which box is open beside the panel. */
  const [side, setSide] = useState<'' | 'sounds' | 'spotify'>('')
  useSecondTick()

  const awake = mode !== 'locked'
  const go = (next: Mode) => {
    setMode(next)
    desktop?.setInteractive(next !== 'locked')
  }
  // Arrange mode and the settings window end with being unlocked, however that happened.
  useEffect(() => {
    if (mode === 'unlocked') return
    setArranging(false)
    setControl(false)
  }, [mode])
  const startArranging = () => {
    go('unlocked')
    setControl(false)
    setArranging(true)
  }
  useEffect(
    () =>
      desktop?.onCommand((cmd) => {
        // The main process already handles the mouse for these two.
        if (cmd === 'hover') setMode((m) => (m === 'locked' ? 'hover' : m))
        else if (cmd === 'passive') setMode('locked')
        else if (cmd === 'palette') go('palette')
        else if (cmd === 'arrange') startArranging()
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
    const areas = { rects, wiggle: s.wiggle, hold: anyDrag() }
    const json = JSON.stringify(areas)
    if (json !== sent.current) desktop?.setHitAreas(areas)
    sent.current = json
  }
  useEffect(report)
  useEffect(() => onDragChange(report))
  const recent = snap?.game.log.slice(-3).reverse() ?? []
  const undo = (seq: number) => act({ type: 'undo', seq })
  const undoable = (e: GameEvent) => !e.undone && Object.keys(e.sips).length > 0 && !snap?.game.log.find((x) => x.seq === e.seq)?.undone

  // Offsets are measured from the chosen corner, so the drag direction depends on which one it is.
  const right = s.corner.endsWith('r')
  const bottom = s.corner.startsWith('b')
  // A designed game rests as a strip and opens downwards from the same spot.
  const bar = spot.bar && place(spot.bar, area, { width: (mode === 'locked' || arranging ? spot.barWidth : spot.width) * s.scale, height: BAR_HEIGHT }, view)
  // While arranging, show it as it rests.
  const strip = !!bar && (mode === 'locked' || arranging)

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
  const grip = useGrip()
  const panelOf = (handle: HTMLElement) => handle.closest('.panel') as HTMLElement
  const move = grip((handle) => {
    // A designed game's panel is held by its centre and top; a corner panel by its offsets.
    if (bar) return dragSpot(panelOf(handle), area, (to) => arrange({ bar: to }))
    const { offsetY } = s
    return (dx, dy) =>
      arrange({
        offsetX: clamp(offsetX + dx * (right ? -1 : 1), 0, maxOffsetX),
        offsetY: clamp(offsetY + dy * (bottom ? -1 : 1), 0, innerHeight - 60),
      })
  })
  const resize = grip((handle) => {
    const panel = panelOf(handle)
    // The centred strip grows both ways, so it follows the pointer at twice the rate.
    if (bar) {
      const key = strip ? 'barWidth' : 'width'
      const from = spot[key]
      return (dx) => arrange({ [key]: clamp(Math.round(from + (2 * dx) / s.scale), 260, Math.floor(innerWidth / s.scale)) })
    }
    const width = s.width
    const height = panel.offsetHeight
    return (dx, dy) =>
      arrange({
        width: clamp(Math.round(width + (dx / s.scale) * (right ? -1 : 1)), 220, Math.min(640, Math.floor((innerWidth - offsetX) / s.scale))),
        height: clamp(Math.round(height + (dy / s.scale) * (bottom ? -1 : 1)), 140, Math.round((innerHeight - 40) / s.scale)),
      })
  })

  return (
    <div class={`hud ${mode} ${designFor(game) ? `theme-${game}` : ''} ${arranging ? 'arranging' : ''}`} style={{ '--accent': s.accent }} onClick={(e) => e.target === e.currentTarget && go('locked')}>
      <div
        class={`panel ${bottom && !bar ? 'bottom' : ''} ${bar ? 'topbar' : ''} ${strip ? 'strip' : ''}`}
        data-hit
        style={
          bar
            ? { left: `${bar.left}px`, top: `${bar.top}px`, transform: `translateX(-50%) scale(${s.scale})`, transformOrigin: 'top center', width: `${strip ? spot.barWidth : spot.width}px`, maxHeight: `${Math.max(160, (innerHeight - bar.top - 8) / s.scale)}px`, opacity: strip ? s.opacity : 1 }
            : { ...position, width: `${s.width}px`, maxHeight: `${Math.max(160, (innerHeight - s.offsetY - 8) / s.scale)}px`, height: s.height && awake ? `${s.height}px` : undefined, opacity: mode === 'locked' ? s.opacity : 1 }
        }
      >
        {awake && <div class="handle" title="Drag to move" {...move} />}
        {strip && (
          <div class="strip-line">
            {snap ? (
              <>
                <ul class="strip-scores">
                  {snap.game.players.map((p) => (
                    <li key={p.id} style={{ '--who': playerColor(p.id) }}>
                      <span>{p.name}</span>
                      <b>{drinksFromSips(p.sips)}</b>
                    </li>
                  ))}
                </ul>
                <Timer app={app} />
                {status(app).bad && <span class="status bad">{status(app).text}</span>}
              </>
            ) : (
              <span>🍺 {app.code ? status(app).text : 'GGOverlay'}</span>
            )}
          </div>
        )}
        <div class="body" hidden={strip}>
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
              <button onClick={startArranging}>✥ Arrange</button>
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
        {awake && <div class={`resize ${bar ? 'se' : `${bottom ? 'n' : 's'}${right ? 'w' : 'e'}`}`} title="Drag to resize" {...resize} />}
      </div>

      {awake && side && (
        <div
          class="panel side"
          data-hit
          style={
            bar
              ? { left: `${clamp(bar.left + (spot.width * s.scale) / 2 + 8, 0, innerWidth - SIDE_WIDTH)}px`, top: `${bar.top}px`, maxHeight: `${Math.max(160, innerHeight - bar.top - 8)}px` }
              : { left: `${sideLeft}px`, [bottom ? 'bottom' : 'top']: `${s.offsetY}px`, maxHeight: `${Math.max(160, innerHeight - s.offsetY - 8)}px` }
          }
        >
          {side === 'sounds' ? <ClipGrid /> : <SpotifyPanel />}
        </div>
      )}

      {snap && mode === 'unlocked' && control && (
        <ControlPanel app={app} close={() => setControl(false)} arrange={startArranging} />
      )}
      {snap && mode === 'unlocked' && arranging && (
        <Arrange
          game={game}
          gameName={designFor(game) ? integration(game)!.name : 'manual rulesets'}
          area={area}
          canUndo={app.canUndo}
          undo={undoSettings}
          reset={() => updateSettings(reset(app.settings.layouts, game, defaults))}
          done={() => setArranging(false)}
        />
      )}

      <DrinkCams awake={awake} arranging={arranging} spot={spot.videos ?? DEFAULT_VIDEOS} area={area} move={(videos) => arrange({ videos })} />

      <Popups arranging={arranging} spot={spot.news ?? DEFAULT_NEWS} area={area} move={(news) => arrange({ news })}>
          {events.map((e) => (
            <div key={e.seq} class={e.sips[app.meId] ? 'mine' : 'other'} style={{ zoom: s.popupScale }} data-hit>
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
      </Popups>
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
  // A layout effect, so keys count from the moment the picker is on screen.
  useLayoutEffect(() => {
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
