import { useEffect, useState } from 'preact/hooks'
import { setGameOptions, undoSettings, updateSettings, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { OverlaySettings } from '../app/screens/OverlaySettings'
import { LIMITS, resetLayout, resetSettings, type Settings } from '../app/store'
import { chooseCameras } from '../cams/camera'
import { DEFAULT_OPTIONS, type GameOptions } from '../core/rounds'
import { spotify } from '../spotify/api'
import './settings.css'

const WAITS = [
  [0, 'Automatic (longer for bigger drinks)'],
  [30, '30 seconds'],
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes'],
  [600, '10 minutes'],
] as const

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'
const percent = (v: number) => `${Math.round(v * 100)}%`

/** Every setting in one place. Personal ones are saved on this device; game rules belong to the host. */
export function SettingsScreen() {
  const app = useApp()
  const s = app.settings
  const [problem, setProblem] = useState('')
  const [overlayUp, setOverlayUp] = useState(false)
  useEffect(() => {
    if (isOverlay) return
    void desktop?.overlayVisible().then(setOverlayUp)
    return desktop?.onOverlayChange(setOverlayUp)
  }, [])
  const options = app.view?.snap?.game.options ?? DEFAULT_OPTIONS
  const host = !!app.view?.isHost
  const game = (patch: Partial<GameOptions>) => setGameOptions({ ...options, ...patch })

  const slider = (label: string, key: keyof typeof LIMITS, show: (v: number) => string) => {
    const [min, max, step] = LIMITS[key]
    return (
      <label>
        {label}: {show(s[key])}
        <input type="range" min={min} max={max} step={step} value={s[key]} onInput={(e) => updateSettings({ [key]: Number(e.currentTarget.value) })} />
      </label>
    )
  }

  return (
    <div class="settings-screen">
      {desktop && !isOverlay && (
        <>
          <button disabled={!overlayUp} onClick={() => desktop!.arrangeOverlay()}>✥ Arrange the overlay</button>
          <p class="muted">{overlayUp ? 'Unlocks it so you can drag and resize the panel, cameras and popups.' : 'Turn the overlay on to arrange it.'}</p>
        </>
      )}
      <section>
        <h3>Drink cameras</h3>
        <label>
          Drink cameras
          <select value={s.cameras} onChange={(e) => void chooseCameras(e.currentTarget.value as Settings['cameras']).then(setProblem)}>
            <option value="off">Off</option>
            <option value="watch">Watch others</option>
            <option value="share">Watch, and show my camera while I drink</option>
          </select>
        </label>
        {problem && <p class="status bad">{problem}</p>}
        {slider('Video size', 'camSize', (v) => `${v} px`)}
        {desktop && (
          <>
            {slider('Overlay opacity', 'camOpacity', percent)}
          </>
        )}
      </section>

      <section>
        <h3>Popups</h3>
        {slider('Stay on screen', 'popupSeconds', (v) => `${v} s`)}
        {desktop && (
          <>
            {slider('Overlay popup size', 'popupScale', percent)}
            {slider('Overlay popup height, top to bottom', 'popupY', percent)}
          </>
        )}
      </section>

      <section>
        <h3>Sound</h3>
        <label class="check">
          <input type="checkbox" checked={s.sound} onChange={(e) => updateSettings({ sound: e.currentTarget.checked })} /> Chime for announcements
        </label>
        {slider('Soundboard volume', 'soundboard', percent)}
      </section>

      {desktop && (
        <section>
          <h3>Overlay panel</h3>
          <OverlaySettings settings={s} change={updateSettings} />
        </section>
      )}

      {spotify && (
        <section>
          <h3>Spotify</h3>
          {slider('Skip buttons jump', 'skipSeconds', (v) => `${v} s`)}
        </section>
      )}

      <section>
        <h3>
          This game {!host && <small>(set by the host)</small>}
        </h3>
        <label class="check">
          <input type="checkbox" disabled={!host} checked={options.drinkCheck} onChange={(e) => game({ drinkCheck: e.currentTarget.checked })} /> Show who is drinking, with cameras and Done
        </label>
        <label>
          Wait for Done
          <select disabled={!host || !options.drinkCheck} value={options.waitSeconds} onChange={(e) => game({ waitSeconds: Number(e.currentTarget.value) })}>
            {WAITS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
      </section>

      <details>
        <summary>Advanced</summary>
        <button disabled={!app.canUndo} onClick={undoSettings}>↶ Undo last settings change</button>
        <button onClick={() => updateSettings(resetLayout(s))}>Reset sizes and positions</button>
        <button onClick={() => updateSettings(resetSettings(s))}>Reset all looks and timing</button>
        <p class="muted">Undo also takes back a reset. None of these touch your camera choice, the game's rules or connections.</p>
      </details>
    </div>
  )
}
