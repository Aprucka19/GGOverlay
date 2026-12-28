import { useEffect, useRef, useState } from 'preact/hooks'
import { describeSips, drinksFromSips, headline } from '../core/format'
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
import { Arrange } from './Arrange'
import { BAR_HEIGHT, designFor, gameArea, moved, place, placement, reset, type Placement } from './layout'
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
  const design = designFor(game)
  const column = design && { width: Math.round(Math.min(260, area.width * design.column.width)), height: Math.round(area.height * design.column.height) }
  // Where the pieces go when nothing has been chosen.
  const videos = spot.videos ?? { x: 0.5, y: 0.72 }
  const news = spot.news ?? { x: 0.5, y: 0.16 }
  const [control, setControl] = useState(false)
  /** Which box is open beside the panel. */
  const [side, setSide] = useState<'' | 'sounds' | 'spotify' | 'waiting'>('')
  useSecondTick()

  const awake = mode !== 'locked'
  const go = (next: Mode) => {
    if (next !== 'unlocked') setArranging(false)
    if (next === 'locked') setSide('')
    setMode(next)
    desktop?.setInteractive(next !== 'locked')
  }
  useEffect(
    () =>
      desktop?.onCommand((cmd) => {
        // The main process already handles the mouse for these two.
        if (cmd === 'hover') setMode((m) => (m === 'locked' ? 'hover' : m))
        else if (cmd === 'passive') setMode('locked')
        // The mouse left the buttons that work without waking: put away what they opened.
        else if (cmd === 'away') setMode((m) => (m === 'locked' && setSide(''), m))
        else if (cmd === 'palette') go('palette')
        else go('unlocked')
      }),
    [],
  )

  const { events, dismiss } = useAnnouncements(
    snap?.game.log,
    (e) => {
      if (s.sound && e.kind !== 'finish') chime()
    },
    10,
  )
  // A list long enough to scroll has to take the mouse, or the wheel would go to the game.
  const stack = useRef<HTMLUListElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    const list = stack.current
    setScrolls(!!list && list.scrollHeight > list.clientHeight + 1)
  })
  // What I owe stays up until Done or Wait; everyone else's penalties are news that times out.
  const rounds = snap?.game.rounds ?? []
  const lined = rounds
    .filter((r) => r.drinkers.includes(app.meId) && !r.done.includes(app.meId))
    .flatMap((r) => snap!.game.log.filter((e) => e.seq === r.seq).map((e) => ({ e, later: !!r.later?.includes(app.meId) })))
    .reverse()
  const now = lined.filter((d) => !d.later).map((d) => d.e)
  const waiting = lined.filter((d) => d.later).map((d) => d.e)
  const others = events.filter((e) => !e.sips[app.meId]).reverse()
  const cards = [...now, ...others].sort((a, b) => b.seq - a.seq)
  const sum = (list: GameEvent[]) => list.reduce((total, e) => total + (e.sips[app.meId] ?? 0), 0)
  const answers = (e: GameEvent) =>
    e.sips[app.meId] ? (
      <>
        <button class="primary" data-direct onClick={() => act({ type: 'done', seq: e.seq })}>Done</button>
        <button data-direct onClick={() => act({ type: 'wait', seq: e.seq })}>Wait</button>
      </>
    ) : (
      <button class="primary" data-direct onClick={() => dismiss(e.seq)}>Got it</button>
    )

  // Tell the main process where the boxes are whenever they move.
  const sent = useRef('')
  const report = () => {
    const boxes = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }))
    // `direct` boxes take clicks as soon as the mouse is on them; the rest need the overlay woken.
    const areas = { rects: boxes('[data-hit]'), direct: boxes('[data-direct]'), wiggle: s.wiggle, hold: !!dragging.current }
    const json = JSON.stringify(areas)
    if (json !== sent.current) desktop?.setHitAreas(areas)
    sent.current = json
  }
  useEffect(report)
  const recent = snap?.game.log.slice(-15).reverse() ?? []
  const undo = (seq: number) => act({ type: 'undo', seq })
  const undoable = (e: GameEvent) => !e.undone && Object.keys(e.sips).length > 0 && !snap?.game.log.find((x) => x.seq === e.seq)?.undone

  // Offsets are measured from the chosen corner, so the drag direction depends on which one it is.
  const right = s.corner.endsWith('r')
  const bottom = s.corner.startsWith('b')
  // A designed game rests as a strip and opens downwards from the same spot.
  const bar = spot.bar && place(spot.bar, area, { width: (awake ? spot.width : spot.barWidth) * s.scale, height: BAR_HEIGHT }, view)
  // While arranging, show it as it rests.
  const strip = !!bar && (mode === 'locked' || arranging)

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
      arrange({
        offsetX: clamp(offsetX + dx * (right ? -1 : 1), 0, maxOffsetX),
        offsetY: clamp(offsetY + dy * (bottom ? -1 : 1), 0, innerHeight - 60),
      })
  })
  const resize = grip((panel) => {
    const width = s.width
    const height = panel.offsetHeight
    return (dx, dy) =>
      arrange({
        width: clamp(Math.round(width + (dx / s.scale) * (right ? -1 : 1)), 220, Math.min(640, Math.floor((innerWidth - offsetX) / s.scale))),
        height: clamp(Math.round(height + (dy / s.scale) * (bottom ? -1 : 1)), 140, Math.round((innerHeight - 40) / s.scale)),
      })
  })

  // Sounds and music are one click away even while the overlay rests.
  const media = snap && (
    <>
      {waiting.length > 0 && (
        <button class={`later-count ${side === 'waiting' ? 'primary' : ''}`} data-direct aria-label={`${describeSips(sum(waiting))} waiting`} title={`${describeSips(sum(waiting))} waiting`} aria-expanded={side === 'waiting'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSide(side === 'waiting' ? '' : 'waiting')}>
          ⏳ {sum(waiting)}
        </button>
      )}
      <button class={side === 'sounds' ? 'primary' : ''} data-direct aria-label="Soundboard" aria-expanded={side === 'sounds'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSide(side === 'sounds' ? '' : 'sounds')}>
        🔊
      </button>
      {(spotify || snap.game.jam) && (
      <button class={side === 'spotify' ? 'primary' : ''} data-direct aria-label="Spotify" aria-expanded={side === 'spotify'} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSide(side === 'spotify' ? '' : 'spotify')}>
        🎵
      </button>
      )}
    </>
  )

  return (
    <div class={`hud ${mode} ${designFor(game) ? `theme-${game}` : ''} ${arranging ? 'arranging' : ''}`} style={{ '--accent': s.accent }} onClick={(e) => e.target === e.currentTarget && go('locked')}>
      <div
        class={`panel ${bottom && !bar ? 'bottom' : ''} ${bar ? 'topbar' : ''} ${strip ? 'strip' : ''}`}
        data-hit
        style={
          bar
            ? { left: `${bar.left}px`, top: `${bar.top}px`, transform: `translateX(-50%) scale(${s.scale})`, transformOrigin: 'top center', width: `${awake ? spot.width : spot.barWidth}px`, maxHeight: `${Math.max(160, (innerHeight - bar.top - 8) / s.scale)}px`, opacity: strip ? s.opacity : 1 }
            : { ...position, width: `${s.width}px`, maxHeight: `${Math.max(160, (innerHeight - s.offsetY - 8) / s.scale)}px`, height: s.height && awake ? `${s.height}px` : undefined, opacity: mode === 'locked' ? s.opacity : 1 }
        }
      >
        {awake && !bar && <div class="handle" title="Drag to move" {...move} />}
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
                <span class="media">{media}</span>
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
          {media}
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
        {awake && !bar && <div class={`resize ${bottom ? 'n' : 's'}${right ? 'w' : 'e'}`} title="Drag to resize" {...resize} />}
      </div>

      {!!side && !!snap && (
        <div
          class="panel side"
          data-hit
          data-direct
          style={
            strip
              ? { left: `${clamp(bar!.left + (spot.barWidth * s.scale) / 2 - SIDE_WIDTH, 8, innerWidth - SIDE_WIDTH - 8)}px`, top: `${bar!.top + BAR_HEIGHT * s.scale + 4}px`, maxHeight: `${Math.max(160, innerHeight / 2)}px` }
              : bar
              ? { left: `${clamp(bar.left + (spot.width * s.scale) / 2 + 8, 0, innerWidth - SIDE_WIDTH)}px`, top: `${bar.top}px`, maxHeight: `${Math.max(160, innerHeight - bar.top - 8)}px` }
              : { left: `${sideLeft}px`, [bottom ? 'bottom' : 'top']: `${s.offsetY}px`, maxHeight: `${Math.max(160, innerHeight - s.offsetY - 8)}px` }
          }
        >
          {side === 'sounds' ? (
            <ClipGrid />
          ) : side === 'spotify' ? (
            <SpotifyPanel />
          ) : (
            <>
              <p class="prompt">{waiting.length ? `${describeSips(sum(waiting))} waiting` : 'Nothing waiting'}</p>
              <ul class="waiting">
                {waiting.map((e) => (
                  <li key={e.seq}>
                    <span>{e.message}</span>
                    <button class="primary" data-direct onClick={() => act({ type: 'done', seq: e.seq })}>Done</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {snap && mode === 'unlocked' && control && (
        <ControlPanel app={app} close={() => setControl(false)} arrange={() => (setControl(false), setArranging(true))} />
      )}
      {snap && mode === 'unlocked' && arranging && (
        <Arrange
          column={column}
          game={game}
          gameName={designFor(game) ? integration(game)!.name : 'manual rulesets'}
          area={area}
          spots={{ videos, news, ...(spot.bar && { bar: spot.bar }) }}
          move={(piece, to) => arrange({ [piece]: to })}
          reset={() => updateSettings(reset(app.settings.layouts, game, defaults))}
          done={() => setArranging(false)}
        />
      )}

      {/* Keyed, so that boxes opening beside it never restart the camera links. */}
      <DrinkCams
        key="cams"
        at={spot.videos ? place(spot.videos, area, column ?? { width: 360, height: 190 }, view) : undefined}
        column={column}
      />

      {cards.length > 0 && (
        <div class={`splash ${cards.length > 1 ? 'many' : ''}`} style={spot.news ? { top: `${place(spot.news, area, { width: 0, height: 120 }, view).top}px`, '--room': `${Math.max(180, Math.round(area.y + area.height * 0.76 - place(spot.news, area, { width: 0, height: 120 }, view).top - 50))}px`, left: `${2 * (area.x + spot.news.x * area.width) - innerWidth}px` } : undefined}>
          {cards.length === 1 ? (
            cards.map((e) => (
              <div key={e.seq} class={e.sips[app.meId] ? 'mine' : 'other'} data-hit>
                <strong>{headline(e, snap!.game.players, app.meId)}</strong>
                <span>{e.message}</span>
                <p class="row">{answers(e)}</p>
              </div>
            ))
          ) : (
            // Several stack up, newest first, each answered on its own. Undo lives in the opened panel.
            <>
              <p class="tally" data-hit>
                {now.length ? `You owe ${describeSips(sum(now))}` : `${others.length} penalties`}
              </p>
                <ul class="stack" ref={stack} data-hit data-direct={scrolls || undefined}>
                  {cards.map((e) => (
                    <li key={e.seq} class={`${e.sips[app.meId] ? 'mine' : 'other'}`}>
                      <strong>{headline(e, snap!.game.players, app.meId)}</strong>
                      <span>{e.message}</span>
                      <p class="row">{answers(e)}</p>
                    </li>
                  ))}
                </ul>
            </>
          )}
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
