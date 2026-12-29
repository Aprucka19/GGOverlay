import { useState } from 'preact/hooks'
import { describeSips, fillMessage } from '../../core/format'
import { eventOf, integration, INTEGRATIONS, suggestEvent, typesFor, isAutomatic } from '../../core/integrations'
import { RULE_QUESTIONS, ruleProblems } from '../../core/ruleQuestions'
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

  const game = integration(set.game)
  const unknown = !!set.game && !game
  /** Switching a set to a game proposes events from each rule's wording; the author checks them. */
  const chooseGame = (id: string) => {
    if (!id) return change({ game: undefined })
    change({ game: id, rules: set.rules.map((r) => (eventOf(id, r.event) ? r : { ...r, event: suggestEvent(id, r) })) })
  }
  const chooseEvent = (i: number, id: string) => {
    const event = eventOf(set.game, id)
    const r = set.rules[i]
    rule(i, { event: id || undefined, ...(event && !typesFor(event).includes(r.type) && { type: typesFor(event)[0] }) })
  }

  const save = () => {
    if (!set.name.trim()) return setError('Give your ruleset a name.')
    try {
      const clean = sanitizeRuleset(set)
      if (game && !clean.rules.some((r) => isAutomatic(r, clean))) return setError('Pick an automatic event for at least one rule, or switch to reporting by hand.')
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
        <label>
          Kind of ruleset
          <select value={set.game ?? ''} onChange={(e) => chooseGame(e.currentTarget.value)}>
            <option value="">Manual: any game, someone taps the rule</option>
            {INTEGRATIONS.map((g) => <option value={g.id}>Automatic: {g.name}</option>)}
            {unknown && <option value={set.game}>Automatic: {set.game} (needs a newer version)</option>}
          </select>
        </label>
        {game && <p class="muted">Choose what fires each rule. Rules left on “by hand” are tapped as usual.</p>}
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
        {set.pace && (
          <label class="check">
            <input type="checkbox" checked={!!set.pace.glass} onChange={(e) => change({ pace: { minutes: set.pace!.minutes, sips: set.pace!.sips, ...(e.currentTarget.checked && { glass: true }) } })} />
            Everyone finishes their glass and shows it empty
          </label>
        )}
      </section>

      <details class="card">
        <summary>Check each rule before you play</summary>
        <ul style="list-style: disc; padding-left: 1.2em">{RULE_QUESTIONS.map((q) => <li>{q}</li>)}</ul>
      </details>

      {set.rules.map((r, i) => (
        <section class="card" key={r.id}>
          <label>
            When…
            <input value={r.trigger} maxLength={120} placeholder="Someone gets team-killed" onInput={(e) => rule(i, { trigger: e.currentTarget.value })} />
          </label>
          {game && (
            <label>
              ⚡ Fires by itself when
              <select value={eventOf(set.game, r.event) ? r.event : ''} disabled={r.type === 'pace'} onChange={(e) => chooseEvent(i, e.currentTarget.value)}>
                <option value="">Never: report by hand</option>
                {game.events.map((e) => <option value={e.id}>{e.label}{e.note ? ` (${e.note.toLowerCase()})` : ''}</option>)}
              </select>
            </label>
          )}
          {ruleProblems(set, i).map((text) => <p class="muted">⚠ {text}</p>)}
          <div class="row">
            <label class="grow">
              Who drinks
              <select value={r.type} onChange={(e) => rule(i, { type: e.currentTarget.value as RuleType })}>
                {Object.entries(RULE_KIND).map(([k, v]) => {
                  const event = eventOf(set.game, r.event)
                  return <option value={k} disabled={!!event && !typesFor(event).includes(k as RuleType)}>{v.icon} {v.label}</option>
                })}
              </select>
            </label>
            <label>{r.type === 'meeting' ? 'Sips to vote on' : 'Sips'}<input class="short" type="number" min="1" max="200" value={r.sips} onInput={(e) => rule(i, { sips: Number(e.currentTarget.value) })} /></label>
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
