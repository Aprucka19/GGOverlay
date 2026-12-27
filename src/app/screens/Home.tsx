import { useEffect, useState } from 'preact/hooks'
import { integration } from '../../core/integrations'
import { CODE_LENGTH, normalizeCode, prettyCode } from '../../net/crypto'
import { hostGame, joinGame, resumeGame, useApp } from '../controller'
import { desktop } from '../desktop'
import { builtIn } from '../sources'
import { loadLastRoom, loadLibrary, loadProfile, saveProfile } from '../store'
import { Modifier } from './Modifier'

export function Home({ invite, openLibrary }: { invite: string; openLibrary: () => void }) {
  useApp()
  const [profile, setProfile] = useState(loadProfile)
  const [code, setCode] = useState('')
  // The invite link is read after the first render.
  useEffect(() => void (invite && setCode(prettyCode(invite))), [invite])
  const sets = [...loadLibrary().map((s) => s.ruleset), ...builtIn]
  const [pick, setPick] = useState(0)
  const last = loadLastRoom()
  const named = profile.name.trim().length > 0
  const joinable = named && normalizeCode(code).length === CODE_LENGTH

  const update = (patch: Partial<typeof profile>) => {
    const next = { ...profile, ...patch }
    setProfile(next)
    saveProfile(next)
  }

  return (
    <div class="page narrow">
      <div class="brand">
        <img src="./icon.png" alt="" />
        <h1>GGOverlay</h1>
        <p class="muted">Groggy Gaming Overlay · v{__APP_VERSION__}</p>
      </div>

      <section class="card">
        <label>
          Your name
          <input value={profile.name} maxLength={24} placeholder="What your friends call you" onInput={(e) => update({ name: e.currentTarget.value })} />
        </label>
        <Modifier value={profile.modifier} onChange={(modifier) => update({ modifier })} />
      </section>

      {last && (
        <button class="wide" onClick={() => void resumeGame()}>
          ↻ {last.snap ? 'Resume hosting' : 'Rejoin'} {prettyCode(last.code)}
        </button>
      )}

      <section class="card">
        <h2>Join friends</h2>
        <form class="row" onSubmit={(e) => (e.preventDefault(), joinable && void joinGame(normalizeCode(code)))}>
          <input class="code" value={code} placeholder="ABCD-EFGH" autocapitalize="characters" autocomplete="off" aria-label="Room code" onInput={(e) => setCode(e.currentTarget.value)} />
          <button class="primary" disabled={!joinable}>Join</button>
        </form>
      </section>

      <section class="card">
        <h2>Start a game</h2>
        <label>
          Ruleset
          <select value={pick} onChange={(e) => setPick(Number(e.currentTarget.value))}>
            {sets.map((r, i) => <option value={i}>{r.game ? '⚡ ' : ''}{r.name} ({r.rules.length} rules)</option>)}
          </select>
        </label>
        {sets[pick]?.game && (
          <p class="muted">⚡ Automatic for {integration(sets[pick].game)?.name ?? 'a newer version of GGOverlay'}: each player connects their own game after joining.</p>
        )}
        <button class="primary wide" disabled={!named} onClick={() => void hostGame(sets[pick])}>Host game</button>
        {!named && <p class="muted">Enter your name first.</p>}
      </section>

      <button class="wide" onClick={openLibrary}>📚 Rulesets</button>
      {desktop && <button class="wide ghost" onClick={() => desktop!.quit()}>Quit GGOverlay</button>}
    </div>
  )
}
