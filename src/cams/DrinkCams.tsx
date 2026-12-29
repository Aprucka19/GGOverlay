import { useState } from 'preact/hooks'
import { act, updateSettings, useApp } from '../app/controller'
import { clamp, useGrip } from '../app/grip'
import { OpenSettings } from '../app/OpenSettings'
import { defaults, LIMITS } from '../app/store'
import { useJustChanged } from '../app/useJustChanged'
import { drinking } from '../core/rounds'
import { BLOCKED } from './camera'
import { DEFAULT_VIDEOS, dragSpot, type Rect, type Spot } from '../overlay/layout'
import { usePlaced } from '../overlay/usePlaced'
import { MeetingRoom } from './MeetingRoom'
import { NoCamera } from './NoCamera'
import { useDrinkVideo } from './useDrinkVideo'
import { Video } from './Video'
import './cams.css'

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'

/** Room for the buttons under my picture, in a column. */
const ANSWERS_HEIGHT = 44

/**
 * The cameras of whoever is drinking, with Done and Wait under my own: the only place they are. While the overlay is `awake` the strip
 * can be dragged and resized. When nobody is drinking, `arranging` (an unlocked overlay) or changing its look
 * in Settings shows a sample in its place.
 */
interface Props {
  awake?: boolean
  arranging?: boolean
  /** Where the overlay's layout puts the strip, and how to save a new place. */
  spot?: Spot
  area?: Rect
  move?: (spot: Spot) => void
  /** Set when this game stacks the videos down one side. */
  column?: { width: number; height: number }
}

export function DrinkCams({ awake = false, arranging = false, spot = DEFAULT_VIDEOS, area = { x: 0, y: 0, width: innerWidth, height: innerHeight }, move, column }: Props) {
  const app = useApp()
  const { camSize, camOpacity } = app.settings
  const game = app.view?.snap?.game
  const rounds = game?.rounds ?? []
  const tiles = drinking(rounds)
  // Resuming an old penalty opens a new round for it, which hiding the old one must not hide.
  const last = rounds.at(-1)
  const latest = last ? `${last.seq}:${last.until}` : ''
  const [hidden, setHidden] = useState('')
  const { peers, camera, problem } = useDrinkVideo(tiles.has(app.meId) || !!game?.meeting)
  const grip = useGrip()
  const placed = usePlaced<HTMLElement>(spot, area)
  const adjusting = useJustChanged(`${camSize} ${camOpacity}`)

  if (!game) return null
  // A meeting has everyone's camera, including anyone who was mid-drink.
  if (game.meeting) return <MeetingRoom app={app} meeting={game.meeting} peers={peers} camera={camera} problem={problem} floating={isOverlay} />
  const shown = game.players.filter((p) => tiles.has(p.id))
  const owe = tiles.get(app.meId) === true
  // It cannot be hidden while it holds my Done button or shows my camera.
  const needed = owe || !!camera
  const visible = shown.length > 0 && (latest !== hidden || needed)
  const sample = !visible && isOverlay && (arranging || adjusting)
  const kindOf = (seq: number) => game.log.find((e) => e.seq === seq)?.kind
  /** What this player is drinking now, neither done nor set aside. */
  const drinkingNow = (id: string) => rounds.filter((r) => r.drinkers.includes(id) && !r.done.includes(id) && !r.later?.includes(id))
  // An empty glass cannot be put off.
  const canWait = drinkingNow(app.meId).filter((r) => kindOf(r.seq) !== 'glass')
  const wait = () => canWait.forEach((r) => act({ type: 'wait', seq: r.seq }))

  /** Sips from the penalties this player has not yet pressed Done for. */
  const owes = (id: string) => drinkingNow(id).reduce((sum, r) => sum + (game.log.find((e) => e.seq === r.seq)?.sips[id] ?? 0), 0)
  // In plain sips: "1 full drink and 1 sip" does not fit on a small tile.
  const amount = (id: string) => (drinkingNow(id).some((r) => kindOf(r.seq) === 'glass') ? 'empty glass' : owes(id) ? `${owes(id)} sip${owes(id) === 1 ? '' : 's'}` : 'drinking…')
  // In a column the pictures shrink as more people drink, so all of them stay on screen.
  const tile = column ? Math.min(Math.round((column.width / 1.4) * (camSize / defaults.camSize)), Math.floor((column.height - 40 - (owe ? ANSWERS_HEIGHT : 0)) / Math.max(1, shown.length)) - 10) : camSize
  const wide = column && Math.round((column.width * camSize) / defaults.camSize)

  const drag = grip((handle) => dragSpot(handle.closest('.cams') as HTMLElement, area, (to) => move?.(to)))
  const resize = grip((handle) => {
    const count = handle.closest('.cams')!.querySelectorAll('li').length || 1
    return (dx) => updateSettings({ camSize: clamp(Math.round(camSize + dx / count), LIMITS.camSize[0], LIMITS.camSize[1]) })
  })
  const place = isOverlay ? { ...placed.style, opacity: camOpacity } : {}

  return (
    <>
      {(visible || sample) && (
        <section ref={placed.ref} class={`cams ${isOverlay ? 'floating' : 'card'} ${column ? 'column' : ''} ${arranging || sample ? 'sample' : ''}`} style={{ '--tile': `${tile}px`, ...(wide && { width: `${wide}px` }), ...place }} data-hit aria-label="Drinking now" {...(arranging || sample ? drag : {})}>
          {awake && <div class="cam-handle" title="Drag to move" {...drag} />}
          <ul>
            {sample && (
              <li class="waiting">
                <div class="nocam" aria-hidden="true">🍺</div>
                <span>Cameras appear here</span>
              </li>
            )}
            {!sample &&
              shown.map((p) => {
                const mine = p.id === app.meId
                const peer = peers.get(p.id)
                const stream = mine ? camera : peer?.live ? peer.stream : null
                const waiting = tiles.get(p.id)
                return (
                  <li key={p.id} data-player={p.name} class={waiting ? 'waiting' : 'done'}>
                    <div class="face">
                      {stream ? <Video stream={stream} mirror={mine} /> : <NoCamera player={p} peer={peer} icon="🍺" />}
                      <span>
                        {p.name} <small>{waiting ? amount(p.id) : '✓ done'}</small>
                      </span>
                    </div>
                    {mine && waiting && (
                      <div class="answers">
                        <button class="primary" data-direct onClick={() => act({ type: 'done' })}>Done</button>
                        {canWait.length > 0 && <button data-direct onClick={wait}>Wait</button>}
                      </div>
                    )}
                  </li>
                )
              })}
          </ul>
          {problem && <p class="status bad">{problem}</p>}
          {problem === BLOCKED && <OpenSettings pane="camera" />}
          {!needed && !sample && (
            <button class="ghost" data-direct onClick={() => setHidden(latest)}>
              Hide
            </button>
          )}
          {awake && <div class="cam-resize" title="Drag to resize" {...resize} />}
        </section>
      )}
    </>
  )
}
