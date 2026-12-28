import { OpenSettings } from '../app/OpenSettings'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useApp } from '../app/controller'
import { clock } from '../core/format'
import { spotify, type NowPlaying } from './api'
import { JamBox } from './Jam'
import './spotify.css'

const POLL_MS = 1500

/** The music box: this computer's Spotify where it can be controlled, and the room's Jam. */
export function SpotifyPanel() {
  return (
    <>
      {spotify && <Player />}
      <JamBox />
    </>
  )
}

/** What the Spotify app on this computer is playing, with its controls. */
function Player() {
  const jam = useApp().view?.snap?.game.jam
  const [now, setNow] = useState<NowPlaying | null>(null)
  const sliding = useRef(false)
  const skip = useApp().settings.skipSeconds

  useEffect(() => {
    let over = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      const next = await spotify!.read()
      if (over) return
      if (!sliding.current) setNow(next)
      timer = setTimeout(poll, POLL_MS)
    }
    void poll()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [])

  const send = async (name: Parameters<NonNullable<typeof spotify>['command']>[0], value?: number) =>
    setNow(await spotify!.command(name, value))

  if (!now) return <p class="muted">Asking Spotify…</p>
  if (now.status === 'closed') return <p class="muted">Open Spotify on this computer to control it here.</p>
  if (now.status === 'stopped') return <p class="muted">Nothing is playing in Spotify.</p>
  if (now.status === 'denied')
    return (
      <>
        <p class="muted">macOS is blocking this. Allow GGOverlay to control Spotify in System Settings → Privacy &amp; Security → Automation.</p>
        <OpenSettings pane="automation" />
      </>
    )
  if (!('title' in now)) return <p class="muted">Spotify did not answer.</p>

  return (
    <div class="spotify">
      <div class="track">
        {now.art && <img src={now.art} alt="" />}
        <p>
          <b>{now.title}</b>
          <span>{now.artist}</span>
          <small>{now.album}</small>
        </p>
      </div>
      <progress max={now.durationMs} value={now.positionMs} />
      <p class="times">
        <small>{clock(now.positionMs)}</small>
        <small>{clock(now.durationMs)}</small>
      </p>
      <div class="controls">
        <button aria-label="Previous track" onClick={() => void send('previous')}>⏮</button>
        <button aria-label={`Back ${skip} seconds`} onClick={() => void send('seek', now.positionMs - skip * 1000)}>−{skip}</button>
        <button class="primary" aria-label={now.status === 'playing' ? 'Pause' : 'Play'} onClick={() => void send('playpause')}>
          {now.status === 'playing' ? '⏸' : '▶'}
        </button>
        <button aria-label={`Forward ${skip} seconds`} onClick={() => void send('seek', now.positionMs + skip * 1000)}>+{skip}</button>
        <button aria-label="Next track" onClick={() => void send('next')}>⏭</button>
      </div>
      <label>
        Spotify volume {now.volume}%
        <input
          type="range"
          min="0"
          max="100"
          value={now.volume}
          onPointerDown={() => (sliding.current = true)}
          onPointerUp={() => (sliding.current = false)}
          onInput={(e) => setNow({ ...now, volume: Number(e.currentTarget.value) })}
          onChange={(e) => ((sliding.current = false), void send('volume', Number(e.currentTarget.value)))}
        />
      </label>
      <p class="muted">
        {jam
          ? 'These are your Spotify’s own buttons. In a Jam, playback is shared, so pause and skip may affect everyone.'
          : 'Controls only your own Spotify. In a Discord listen along, pausing or skipping can drop you out of sync.'}
      </p>
    </div>
  )
}
