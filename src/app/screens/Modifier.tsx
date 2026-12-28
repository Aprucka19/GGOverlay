import { describeStrength } from '../../core/format'
import { act, type AppState } from '../controller'

const CHOICES = [
  [0.5, 'Lightweight ½×'],
  [0.75, 'Easy ¾×'],
  [1, 'Normal 1×'],
  [1.5, 'Heavy 1½×'],
  [2, 'Legend 2×'],
] as const

export function Modifier({ value, onChange, locked }: { value: number; onChange: (v: number) => void; locked?: boolean }) {
  return (
    <label>
      Drinking strength{locked && ' (set by the host)'}
      <select value={value} disabled={locked} onChange={(e) => onChange(Number(e.currentTarget.value))}>
        {CHOICES.map(([v, label]) => <option value={v}>{label}</option>)}
        {!CHOICES.some(([v]) => v === value) && <option value={value}>{value}×</option>}
      </select>
    </label>
  )
}

/** The host's say over everyone else's strength. It holds until handed back. */
export function Strengths({ app }: { app: AppState }) {
  const others = app.view!.snap!.game.players.filter((p) => p.id !== app.meId)
  if (!app.view!.isHost || !others.length) return null
  return (
    <>
      <h3>Drinking strength</h3>
      <ul class="plain">
        {others.map((p) => (
          <li class="row" key={p.id}>
            <span class="grow">{p.name}</span>
            <select
              aria-label={`${p.name}'s drinking strength`}
              value={p.own === undefined ? '' : String(p.modifier)}
              onChange={(e) => act({ type: 'strength', playerId: p.id, modifier: e.currentTarget.value ? Number(e.currentTarget.value) : null })}
            >
              <option value="">Their choice: {describeStrength(p.own ?? p.modifier)}</option>
              {CHOICES.map(([v, label]) => <option key={v} value={String(v)}>{label}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </>
  )
}
