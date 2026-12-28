import { useEffect, useRef, useState } from 'preact/hooks'
import { describeSips } from '../core/format'
import { drinking } from '../core/rounds'
import { act, sendSignal, updateSettings, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { OpenSettings } from '../app/OpenSettings'
import type { Settings } from '../app/store'
import { connectRoom, onSignal, sendToRoom } from './bridge'
import { createMesh, type Mesh } from './mesh'
import './cams.css'

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'
if (!isOverlay) connectRoom(sendSignal)

/** getUserMedia, once the system has agreed. A refusal reads the same as the browser's own. */
async function openCamera(video: MediaTrackConstraints) {
  if (desktop && !(await desktop.cameraAccess())) throw new DOMException('refused', 'NotAllowedError')
  return navigator.mediaDevices.getUserMedia({ video, audio: false })
}

const SIZE = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } }

/**
 * One window per device does the video: the overlay while it is up, otherwise the main window.
 * A hidden overlay counts as no window at all, so nothing is sent that cannot be seen to be sent.
 */
function useIsVideoWindow() {
  const [active, setActive] = useState(true)
  useEffect(() => {
    if (isOverlay) return desktop?.onOverlayShown(setActive)
    void desktop?.overlayVisible().then((up) => setActive(!up))
    return desktop?.onOverlayChange((up) => setActive(!up))
  }, [])
  return active
}

/** The cameras of whoever is drinking, and the Done button. */
export function DrinkCams({ at, column }: { at?: { left: number; top: number }; column?: { width: number; height: number } } = {}) {
  const app = useApp()
  const game = app.view?.snap?.game
  const mode = app.settings.cameras
  const active = useIsVideoWindow()
  const [, setTick] = useState(0)
  const [mesh, setMesh] = useState<Mesh | null>(null)
  const [camera, setCamera] = useState<MediaStream | null>(null)
  const [problem, setProblem] = useState('')
  const [hidden, setHidden] = useState(0)
  const blocked = problem === BLOCKED

  const rounds = game?.rounds ?? []
  const tiles = drinking(rounds)
  const latest = rounds.at(-1)?.seq ?? 0
  const inGame = !!game?.players.some((p) => p.id === app.meId)
  const owe = tiles.get(app.meId) === true
  const players = useRef(game?.players)
  players.current = game?.players

  const connect = active && inGame && mode !== 'off'
  useEffect(() => {
    if (!connect) return
    const mesh = createMesh({
      player: app.meId,
      ice: app.settings.ice,
      send: sendToRoom,
      allowed: (id) => !!players.current?.some((p) => p.id === id),
      onChange: () => setTick((n) => n + 1),
    })
    const stop = onSignal(mesh.handle)
    setMesh(mesh)
    return () => {
      stop()
      mesh.close()
      setMesh(null)
    }
  }, [connect, app.meId, app.code])

  // The camera is only opened while a round I am in is running, so its light tells the truth.
  const wantCamera = !!mesh && mode === 'share' && tiles.has(app.meId)
  useEffect(() => {
    if (!wantCamera) return
    let stream: MediaStream | undefined
    let over = false
    setProblem('')
    openCamera(SIZE).then(
      (s) => {
        if (over) return s.getTracks().forEach((t) => t.stop())
        stream = s
        setCamera(s)
        mesh!.setTrack(s.getVideoTracks()[0])
      },
      (e: Error) => !over && setProblem(cameraProblem(e)),
    )
    return () => {
      over = true
      mesh!.setTrack(null)
      stream?.getTracks().forEach((t) => t.stop())
      setCamera(null)
    }
  }, [wantCamera, mesh])

  if (!game) return null
  const peers = mesh?.peers() ?? new Map()
  const shown = game.players.filter((p) => tiles.has(p.id))
  const visible = shown.length > 0 && (latest !== hidden || !!camera)
  const done = () => act({ type: 'done' })
  /** Sips from the penalties this player has not yet pressed Done for. */
  const owes = (id: string) =>
    rounds.reduce((sum, r) => (r.drinkers.includes(id) && !r.done.includes(id) && !r.later?.includes(id) ? sum + (game.log.find((e) => e.seq === r.seq)?.sips[id] ?? 0) : sum), 0)
  // In a column the pictures shrink as more people drink, so all of them stay on screen.
  const tile = column && Math.min(Math.round(column.width / 1.4), Math.floor((column.height - 40) / Math.max(1, shown.length)) - 10)
  // Open the camera once when opting in, so the system asks for permission now and not mid-drink.
  const choose = async (cameras: Settings['cameras']) => {
    updateSettings({ cameras })
    setProblem('')
    if (cameras !== 'share') return
    try {
      ;(await openCamera(SIZE)).getTracks().forEach((t) => t.stop())
    } catch (e) {
      setProblem(cameraProblem(e as Error))
    }
  }

  return (
    <>
      {visible && (
        <section
          class={`cams ${isOverlay ? 'floating' : 'card'} ${column ? 'column' : ''}`}
          style={at && { left: `${at.left}px`, top: `${at.top}px`, bottom: 'auto', ...(column && { width: `${column.width}px`, '--tile': `${tile}px` }) }}
          data-hit
          aria-label="Drinking now"
        >
          <ul>
            {shown.map((p) => {
              const mine = p.id === app.meId
              const peer = peers.get(p.id)
              const stream = mine ? camera : peer?.live ? peer.stream : null
              const waiting = tiles.get(p.id)
              return (
                <li key={p.id} data-player={p.name} class={waiting ? 'waiting' : 'done'}>
                  {stream ? <Video stream={stream} mirror={mine} /> : <div class="nocam" aria-hidden="true">🍺</div>}
                  <span>
                    {p.name} <small>{waiting ? (owes(p.id) ? describeSips(owes(p.id)) : 'drinking…') : '✓ done'}</small>
                  </span>
                  {mine && waiting && <button class="primary" data-direct onClick={done}>Done</button>}
                </li>
              )
            })}
          </ul>
          {problem && <p class="status bad">{problem}</p>}
          {blocked && <OpenSettings pane="camera" />}
          {!camera && (
            <button class="ghost" data-direct onClick={() => setHidden(latest)}>
              Hide
            </button>
          )}
        </section>
      )}
      {!isOverlay && (
        <div class="page cam-setting">
          {owe && !visible && <button class="primary" onClick={done}>Done drinking</button>}
          <label>
            Drink cameras
            <select value={mode} onChange={(e) => void choose(e.currentTarget.value as Settings['cameras'])}>
              <option value="off">Off</option>
              <option value="watch">Watch others</option>
              <option value="share">Watch, and show my camera while I drink</option>
            </select>
          </label>
          {problem && !visible && <p class="status bad">{problem}</p>}
          {blocked && !visible && <OpenSettings pane="camera" />}
        </div>
      )}
    </>
  )
}

const BLOCKED = 'Camera blocked. Allow it for GGOverlay in your system privacy settings, then restart.'

function cameraProblem(e: Error) {
  if (e.name === 'NotAllowedError') return BLOCKED
  // Windows gives one app the camera unless "Multi-app camera" is on for it.
  if (e.name === 'NotReadableError') return 'Another app has the camera to itself. On Windows 11, turn on Multi-app camera for it.'
  return `Camera unavailable (${e.name}).`
}

function Video({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return <video ref={ref} class={mirror ? 'mirror' : ''} autoPlay playsInline muted />
}
