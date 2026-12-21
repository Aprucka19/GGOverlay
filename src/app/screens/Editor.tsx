import { useState } from 'preact/hooks'
import { describeSips, fillMessage } from '../../core/format'
import { newId, sanitizeRuleset } from '../../core/rulesets'
import type { Rule, Ruleset, RuleType } from '../../core/types'
import { act } from '../controller'
import { saveToLibrary } from '../store'
import { RULE_KIND } from './Board'

export interface Draft {
  ruleset: Ruleset
  id?: string
  /** Editing the rules of the game in progress. */
  live?: boolean
}

const newRule = (): Rule => ({ id: newId(), type: 'one', trigger: '', message: '', sips: 2 })
export const emptyRuleset = (): Ruleset => ({
  format: 'ggoverlay/ruleset',
  version: 2,
  name: '',
  author: '',
  description: '',
  pace: null,
  rules: [newRule()],
})

export function Editor({ draft, done }: { draft: Draft; done: () => void }) {
  const [set, setSet] = useState(draft.ruleset)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const change = (patch: Partial<Ruleset>) => (setSet({ ...set, ...patch }), setDirty(true))
  const rule = (i: number, patch: Partial<Rule>) => change({ rules: set.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const move = (i: number, by: number) => {
    const rules = [...set.rules]
    ;[rules[i], rules[i + by]] = [rules[i + by], rules[i]]
    change({ rules })
  }

  const save = () => {
    if (!set.name.trim()) return setError('Give your ruleset a name.')
    try {
      const clean = sanitizeRuleset(set)
      if (draft.live) act({ type: 'ruleset', ruleset: clean })
      else saveToLibrary(clean, draft.id)
      done()
    } catch {
      setError('Add at least one rule that says what triggers it.')
    }
  }

  return (
    <div class="page narrow">
      <header class="bar">
        <button onClick={() => (!dirty || confirm('Discard your changes?')) && done()}>← Back</button>
        <h1 class="grow">{draft.live ? 'Edit rules in play' : 'Edit ruleset'}</h1>
        <button class="primary" onClick={save}>{draft.live ? 'Apply' : 'Save'}</button>
      </header>
      {error && <p class="notice" role="alert">{error}</p>}
      <section class="card">
        <label>Name<input value={set.name} maxLength={60} onInput={(e) => change({ name: e.currentTarget.value })} /></label>
        <label>Author<input value={set.author} maxLength={40} onInput={(e) => change({ author: e.currentTarget.value })} /></label>
        <label>Description<input value={set.description} maxLength={240} onInput={(e) => change({ description: e.currentTarget.value })} /></label>
        <label class="check">
          <input type="checkbox" checked={!!set.pace} onChange={(e) => change({ pace: e.currentTarget.checked ? { minutes: 30, sips: 20 } : null })} />
          Timed drinking pace
        </label>
        {set.pace && (
          <div class="row">
            <label class="grow">Every (minutes)<input type="number" min="1" max="240" value={set.pace.minutes} onInput={(e) => change({ pace: { ...set.pace!, minutes: Number(e.currentTarget.value) } })} /></label>
            <label class="grow">Sips due<input type="number" min="1" max="200" value={set.pace.sips} onInput={(e) => change({ pace: { ...set.pace!, sips: Number(e.currentTarget.value) } })} /></label>
          </div>
        )}
      </section>

      {set.rules.map((r, i) => (
        <section class="card" key={r.id}>
          <label>
            When…
            <input value={r.trigger} maxLength={120} placeholder="Someone gets team-killed" onInput={(e) => rule(i, { trigger: e.currentTarget.value })} />
          </label>
          <div class="row">
            <label class="grow">
              Who drinks
              <select value={r.type} onChange={(e) => rule(i, { type: e.currentTarget.value as RuleType })}>
                {Object.entries(RULE_KIND).map(([k, v]) => <option value={k}>{v.icon} {v.label}</option>)}
              </select>
            </label>
            <label>Sips<input class="short" type="number" min="1" max="200" value={r.sips} onInput={(e) => rule(i, { sips: Number(e.currentTarget.value) })} /></label>
          </div>
          <label>
            Announcement (optional)
            <input value={r.message} maxLength={200} placeholder="{player} drinks {drink}." onInput={(e) => rule(i, { message: e.currentTarget.value })} />
          </label>
          {r.message && <p class="muted">“{fillMessage(r.message, 'Sam', describeSips(r.sips || 1))}”</p>}
          <div class="row">
            <button class="ghost" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button class="ghost" disabled={i === set.rules.length - 1} onClick={() => move(i, 1)}>↓</button>
            <span class="grow" />
            <button class="danger" disabled={set.rules.length === 1} onClick={() => change({ rules: set.rules.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        </section>
      ))}
      <button class="wide" disabled={set.rules.length >= 60} onClick={() => change({ rules: [...set.rules, newRule()] })}>+ Add rule</button>
    </div>
  )
}
