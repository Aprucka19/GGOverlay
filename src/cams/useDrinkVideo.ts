import { useEffect, useRef, useState } from 'preact/hooks'
import { sendSignal, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { connectRoom, onSignal, sendToRoom } from './bridge'
import { cameraProblem, MEETING_VIDEO, openCamera, VIDEO } from './camera'
import { createMesh, MAX_BITRATE, MEETING_BITRATE, type Mesh, type Peer } from './mesh'

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'
if (!isOverlay) connectRoom(sendSignal)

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

/** The links to the others, and my camera while `inRound` (a round I drink in is running). */
export function useDrinkVideo(inRound: boolean) {
  const app = useApp()
  const game = app.view?.snap?.game
  const mode = app.settings.cameras
  const active = useIsVideoWindow()
  const [, setTick] = useState(0)
  const [mesh, setMesh] = useState<Mesh | null>(null)
  const [camera, setCamera] = useState<MediaStream | null>(null)
  const [problem, setProblem] = useState('')
  const players = useRef(game?.players)
  players.current = game?.players

  // No links at all unless there could be something to show.
  const connect = active && mode !== 'off' && (game?.options?.drinkCheck !== false || !!game?.meeting) && !!game?.players.some((p) => p.id === app.meId)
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
  const wantCamera = !!mesh && mode === 'share' && inRound
  useEffect(() => {
    if (!wantCamera) return
    let stream: MediaStream | undefined
    let over = false
    setProblem('')
    openCamera().then(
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

  const meeting = !!game?.meeting
  useEffect(() => {
    mesh?.setBitrate(meeting ? MEETING_BITRATE : MAX_BITRATE)
    // A camera that cannot do it carries on as it was.
    void camera?.getVideoTracks()[0]?.applyConstraints(meeting ? MEETING_VIDEO : VIDEO).catch(() => {})
  }, [meeting, mesh, camera])

  return { peers: mesh?.peers() ?? new Map<string, Peer>(), camera, problem }
}
