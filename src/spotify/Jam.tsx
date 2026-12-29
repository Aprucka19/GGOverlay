import { useState } from 'preact/hooks'
import { jamLink } from '../core/jam'
import { act, useApp } from '../app/controller'
import { desktop } from '../app/desktop'
import { CopyButton } from '../app/ui'
import './spotify.css'

// The overlay rarely has the keyboard or a focused clipboard, so it only offers buttons.
const inOverlay = new URLSearchParams(location.search).get('view') === 'overlay'

function join(url: string) {
  if (desktop) void desktop.openJam(url)
  else window.open(url, '_blank', 'noopener')
}

/** The room's Spotify Jam: join the shared one, or share one you started in Spotify. */
export function JamBox() {
  const snap = useApp().view?.snap
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  if (!snap) return null
  const { jam, players } = snap.game

  const share = (input: string | null, copied = false) => {
    const url = jamLink(input)
    setProblem(url ? '' : `${copied ? 'The last thing you copied has no Jam link in it' : 'That is not a Jam link'}. In Spotify: your Jam → Invite → Share link.`)
    if (!url) return
    act({ type: 'jam', url })
    setText('')
  }

  return (
    <div class="jam">
      {jam ? (
        <>
          <p>
            🎵 <b>{players.find((p) => p.id === jam.by)?.name ?? 'Someone'}</b> shared a Spotify Jam
          </p>
          <div class="row">
            <button class="primary" onClick={() => join(jam.url)}>Join Jam</button>
            {!inOverlay && <CopyButton text={jam.url} label="Copy link" />}
            <button onClick={() => act({ type: 'jam', url: null })}>Stop sharing</button>
          </div>
          <p class="muted">
            Joining from elsewhere needs Spotify Premium. If Spotify opens without asking you to join, open the link on your phone and then play on this computer
            through Spotify Connect.
          </p>
        </>
      ) : (
        <>
          <p class="muted">
            Start a Jam in Spotify (needs Premium), choose Invite → Share link, then {desktop ? 'press the button below' : 'paste it below'}.
          </p>
          {desktop && <button onClick={async () => share(await desktop!.jamFromClipboard(), true)}>Share the Jam link I copied</button>}
          {!inOverlay && (
            <form
              class="row"
              onSubmit={(e) => {
                e.preventDefault()
                share(text)
              }}
            >
              <input aria-label="Spotify Jam link" placeholder="https://spotify.link/…" value={text} onInput={(e) => setText(e.currentTarget.value)} />
              <button disabled={!text.trim()}>Share</button>
            </form>
          )}
          {problem && <p class="status bad">{problem}</p>}
        </>
      )}
    </div>
  )
}
