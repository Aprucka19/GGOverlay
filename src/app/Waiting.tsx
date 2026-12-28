import { describeSips } from '../core/format'
import { act, useApp } from './controller'

/** The drinks I set aside, newest first. Resuming one puts my camera up and tells everyone. */
export function useWaiting() {
  const app = useApp()
  const game = app.view?.snap?.game
  return (game?.rounds ?? [])
    .filter((r) => r.later?.includes(app.meId) && r.drinkers.includes(app.meId) && !r.done.includes(app.meId))
    .flatMap((r) => game!.log.filter((e) => e.seq === r.seq))
    .sort((a, b) => b.seq - a.seq)
}

export function WaitingList({ onResume }: { onResume?: () => void }) {
  const app = useApp()
  return (
    <ul class="waiting">
      {useWaiting().map((e) => (
        <li key={e.seq}>
          <span>
            <strong>{e.kind === 'glass' ? 'Empty glass' : describeSips(e.sips[app.meId])}</strong> · {e.message}
          </span>
          <button class="primary" data-direct onClick={() => (act({ type: 'resume', seq: e.seq }), onResume?.())}>Resume</button>
        </li>
      ))}
    </ul>
  )
}
