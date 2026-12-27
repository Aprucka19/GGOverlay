import { useEffect, useRef, useState } from 'preact/hooks'
import { act, updateSettings, useApp } from '../app/controller'
import { clamp, useGrip } from '../app/grip'
import { LIMITS } from '../app/store'
import { useJustChanged } from '../app/useJustChanged'
import { drinking } from '../core/rounds'
import { DEFAULT_VIDEOS, dragSpot, type Rect, type Spot } from '../overlay/layout'
import { usePlaced } from '../overlay/usePlaced'
import { useDrinkVideo } from './useDrinkVideo'
import './cams.css'

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'

/**
 * The cameras of whoever is drinking, and the Done button. While the overlay is `awake` the strip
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
}

export function DrinkCams({ awake = false, arranging = false, spot = DEFAULT_VIDEOS, area = { x: 0, y: 0, width: innerWidth, height: innerHeight }, move }: Props) {
  const app = useApp()
  const { camSize, camOpacity } = app.settings
  const game = app.view?.snap?.game
  const rounds = game?.rounds ?? []
  const tiles = drinking(rounds)
  const latest = rounds.at(-1)?.seq ?? 0
  const [hidden, setHidden] = useState(0)
  const { peers, camera, problem } = useDrinkVideo(tiles.has(app.meId))
  const grip = useGrip()
  const placed = usePlaced<HTMLElement>(spot, area)
  const adjusting = useJustChanged(`${camSize} ${camOpacity}`)

  if (!game) return null
  const watching = camera ? [...peers.values()].filter((p) => p.connected).length : 0
  const shown = game.players.filter((p) => tiles.has(p.id))
  const owe = tiles.get(app.meId) === true
  // It cannot be hidden while it holds my Done button or shows my camera.
  const needed = owe || !!camera
  const visible = shown.length > 0 && (latest !== hidden || needed)
  const sample = !visible && isOverlay && (arranging || adjusting)
  const done = () => act({ type: 'done' })

  const drag = grip((handle) => dragSpot(handle.closest('.cams') as HTMLElement, area, (to) => move?.(to)))
  const resize = grip((handle) => {
    const count = handle.closest('.cams')!.querySelectorAll('li').length || 1
    return (dx) => updateSettings({ camSize: clamp(Math.round(camSize + dx / count), LIMITS.camSize[0], LIMITS.camSize[1]) })
  })
  const place = isOverlay ? { ...placed.style, opacity: camOpacity } : {}

  return (
    <>
      {(visible || sample) && (
        <section ref={placed.ref} class={`cams ${isOverlay ? 'floating' : 'card'} ${arranging || sample ? 'sample' : ''}`} style={{ '--tile': `${camSize}px`, ...place }} data-hit aria-label="Drinking now" {...(arranging || sample ? drag : {})}>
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
                    {stream ? <Video stream={stream} mirror={mine} /> : <div class="nocam" aria-hidden="true">🍺</div>}
                    {mine && camera && <b class="live">● {watching ? `LIVE to ${watching}` : 'Camera on'}</b>}
                    <span>
                      {p.name} <small>{waiting ? 'drinking…' : '✓ done'}</small>
                    </span>
                    {mine && waiting && <button class="primary" onClick={done}>Done</button>}
                  </li>
                )
              })}
          </ul>
          {problem && <p class="status bad">{problem}</p>}
          {!needed && !sample && (
            <button class="ghost" onClick={() => setHidden(latest)}>
              Hide
            </button>
          )}
          {awake && <div class="cam-resize" title="Drag to resize" {...resize} />}
        </section>
      )}
    </>
  )
}

function Video({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return <video ref={ref} class={mirror ? 'mirror' : ''} autoPlay playsInline muted />
}
