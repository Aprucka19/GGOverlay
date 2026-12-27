import { useState } from 'preact/hooks'
import { clock, describeSips, drinksFromSips } from '../../core/format'
import { isAutomatic } from '../../core/integrations'
import type { Rule, RuleType } from '../../core/types'
import type { AppState } from '../controller'
import { act } from '../controller'

export const RULE_KIND: Record<RuleType, { label: string; icon: string }> = {
  one: { label: 'One player drinks', icon: '🎯' },
  all: { label: 'Everyone drinks', icon: '🍻' },
  others: { label: 'Everyone else drinks', icon: '🛡️' },
  pace: { label: 'Keep pace', icon: '⏱️' },
}

export function playerColor(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 70% 62%)`
}

/** Players and rules: the part used mid-game, shared by the app and the overlay. */
export function Board({ app, compact }: { app: AppState; compact?: boolean }) {
  const [armed, setArmed] = useState<Rule | null>(null)
  const snap = app.view?.snap
  if (!snap) return null
  const { players, ruleset } = snap.game

  const choose = (rule: Rule) => {
    if (rule.type === 'all' || rule.type === 'pace') act({ type: 'trigger', ruleId: rule.id })
    else setArmed(armed?.id === rule.id ? null : rule)
  }
  const target = (id: string) => {
    if (!armed) return
    act({ type: 'trigger', ruleId: armed.id, targetId: id })
    setArmed(null)
  }

  return (
    <>
      <ul class={`players ${armed ? 'picking' : ''}`}>
        {players.map((p) => (
          <li key={p.id}>
            <button class={`player ${snap.online.includes(p.id) ? '' : 'away'}`} style={{ '--who': playerColor(p.id) }} disabled={!armed} onClick={() => target(p.id)}>
              <span class="name">
                {p.name}
                {p.id === app.meId && <small> you</small>}
              </span>
              <b>{drinksFromSips(p.sips)}</b>
              <small>{p.sips} sips{p.modifier !== 1 && ` · ${p.modifier}×`}</small>
            </button>
          </li>
        ))}
      </ul>
      {armed && (
        <p class="prompt" role="status">
          {armed.type === 'one' ? 'Who drinks?' : 'Who is spared?'} <button class="ghost" onClick={() => setArmed(null)}>Cancel</button>
        </p>
      )}
      <ul class={`rules ${compact ? 'compact' : ''}`}>
        {ruleset.rules.map((r) => (
          <li key={r.id}>
            <button class={`rule ${armed?.id === r.id ? 'armed' : ''}`} onClick={() => choose(r)} title={RULE_KIND[r.type].label}>
              <span aria-hidden="true">{RULE_KIND[r.type].icon}</span>
              <span class="trigger">
                {r.trigger}
                {isAutomatic(r, ruleset) && <span class="bolt" title="Fires by itself for connected players"> ⚡</span>}
              </span>
              <small>{describeSips(r.sips)}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function Timer({ app }: { app: AppState }) {
  const game = app.view?.snap?.game
  if (!game) return null
  const elapsed = Date.now() - game.startedAt
  const pace = game.ruleset.pace
  const next = pace ? pace.minutes * 60_000 - (elapsed % (pace.minutes * 60_000)) : 0
  return (
    <span class="timer">
      {clock(elapsed)}
      {pace && <small> · pace check in {clock(next)}</small>}
    </span>
  )
}
