import { useEffect, useState } from 'preact/hooks'
import { decodeRuleset } from '../core/share'
import type { Ruleset } from '../core/types'
import { normalizeCode, CODE_LENGTH } from '../net/crypto'
import { joinGame, leave, useApp } from './controller'
import { Game } from './screens/Game'
import { Home } from './screens/Home'
import { Library } from './screens/Library'
import { Editor, type Draft } from './screens/Editor'
import { loadProfile, saveProfile } from './store'
import { Sheet } from './ui'
import { UpdateBanner } from './UpdateBanner'
import { AutoDetect } from '../detect/AutoDetect'
import { DrinkCams } from '../cams/DrinkCams'
import { onDoneKey } from '../cams/hotkey'

export type Page = { name: 'home' } | { name: 'library' } | { name: 'editor'; draft: Draft }

export function App() {
  const app = useApp()
  const [page, setPage] = useState<Page>({ name: 'home' })
  const [shared, setShared] = useState<Ruleset | null>(null)
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')

  // Invite links (#join=CODE) and ruleset share links (#r=...).
  useEffect(() => {
    const open = async () => {
      const hash = new URLSearchParams(location.hash.slice(1))
      if (!hash.size) return
      history.replaceState(null, '', location.pathname + location.search)
      const code = normalizeCode(hash.get('join') ?? '')
      // `p` links a second device (phone as remote) to the same player.
      const player = hash.get('p')
      if (player) saveProfile({ ...loadProfile(), id: player, name: hash.get('n') ?? loadProfile().name })
      if (code.length === CODE_LENGTH) {
        if (loadProfile().name) await joinGame(code)
        else setInvite(code)
      }
      const rules = hash.get('r')
      if (rules) await decodeRuleset(rules).then(setShared, () => setError('That share link is damaged.'))
    }
    void open()
    addEventListener('hashchange', open)
    return () => removeEventListener('hashchange', open)
  }, [])

  useEffect(onDoneKey, [])

  const edit = (draft: Draft) => setPage({ name: 'editor', draft })

  let screen
  if (page.name === 'editor') screen = <Editor draft={page.draft} done={() => setPage(app.code ? { name: 'home' } : { name: 'library' })} />
  else if (page.name === 'library') screen = <Library edit={edit} back={() => setPage({ name: 'home' })} />
  else if (app.code) screen = <Game edit={edit} library={() => setPage({ name: 'library' })} />
  else screen = <Home invite={invite} openLibrary={() => setPage({ name: 'library' })} />

  return (
    <main>
      <UpdateBanner />
      {screen}
      {app.code && <AutoDetect />}
      {app.code && <DrinkCams />}
      {app.view?.ended && (
        <Sheet title="Game over" onClose={() => void leave()}>
          <p>The host ended the game.</p>
          <button class="primary" onClick={() => void leave()}>Back to start</button>
        </Sheet>
      )}
      {shared && (
        <Sheet title="Shared ruleset" onClose={() => setShared(null)}>
          <p>
            <b>{shared.name}</b> — {shared.rules.length} rules{shared.author && ` by ${shared.author}`}
          </p>
          <ul class="plain">{shared.rules.map((r) => <li>{r.trigger}</li>)}</ul>
          <button class="primary" onClick={() => (setShared(null), edit({ ruleset: shared }))}>Review and save</button>
        </Sheet>
      )}
      {error && (
        <Sheet title="Sorry" onClose={() => setError('')}>
          <p>{error}</p>
        </Sheet>
      )}
    </main>
  )
}
