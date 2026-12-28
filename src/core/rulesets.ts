import { eventOf, typesFor } from './integrations'
import type { Rule, Ruleset, RuleType } from './types'

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export const cleanName = (v: unknown) => text(v, 24) || 'Player'
export const newId = () => Math.random().toString(36).slice(2, 10)

const TYPES: Record<string, RuleType> = {
  one: 'one', all: 'all', others: 'others', pace: 'pace', meeting: 'meeting',
  individual: 'one', group: 'all', allbutone: 'others', eventpace: 'pace',
}

/** Ids of games and events. Unknown ones are kept: a newer version of the app may know them. */
const slugId = (v: unknown) => (typeof v === 'string' && /^[a-z0-9-]{1,24}$/.test(v) ? v : '')

function sanitizeEvent(raw: unknown, type: RuleType, game: string): string {
  const event = slugId(raw)
  if (!game || !event || type === 'pace') return ''
  const known = eventOf(game, event)
  return known && !typesFor(known).includes(type) ? '' : event
}

function sanitizeRule(raw: any, index: number, game: string): Rule | null {
  if (!raw || typeof raw !== 'object') return null
  const rawType = raw.type ?? raw.PunishmentType ?? (raw.IsGroupPunishment ? 'group' : 'individual')
  const type = TYPES[String(rawType).toLowerCase()] ?? 'one'
  const trigger = text(raw.trigger ?? raw.RuleDescription, 120)
  if (!trigger) return null
  const message = text(raw.message ?? raw.PunishmentDescription, 200)
    .replaceAll('{0}', '{player}')
    .replaceAll('{1}', '{drink}')
  const fallback = type === 'meeting' ? `${trigger}: {player}?` : type === 'all' ? `${trigger}. Everyone drinks {drink}.` : `{player} drinks {drink}. (${trigger})`
  const event = sanitizeEvent(raw.event, type, game)
  return {
    id: text(raw.id, 16) || `r${index}`,
    type,
    trigger,
    message: message || fallback,
    sips: int(raw.sips ?? raw.PunishmentQuantity, 1, 200, 1),
    ...(event && { event }),
    ...(type === 'meeting' && raw.unanimous === true && { unanimous: true }),
  }
}

/**
 * Accepts anything that might be a ruleset (current format, the 1.x .json files, or a bare rule array)
 * and returns a safe one. Throws when there is nothing usable.
 */
export function sanitizeRuleset(raw: unknown, fallbackName = 'Imported rules'): Ruleset {
  const obj: any = Array.isArray(raw) ? { rules: raw } : raw
  const list = obj?.rules ?? obj?.Rules
  if (!Array.isArray(list)) throw new Error('That is not a GGOverlay ruleset: it has no list of rules.')
  const game = slugId(obj.game)
  const seen = new Set<string>()
  const rules: Rule[] = []
  list.slice(0, 60).forEach((r, i) => {
    const rule = sanitizeRule(r, i, game)
    if (!rule) return
    while (seen.has(rule.id)) rule.id = newId()
    seen.add(rule.id)
    rules.push(rule)
  })
  if (!rules.length) throw new Error('That ruleset has no rules in it.')
  const minutes = obj.pace?.minutes ?? obj.Pace
  const sips = obj.pace?.sips ?? obj.PaceQuantity
  return {
    format: 'ggoverlay/ruleset',
    version: 2,
    name: text(obj.name, 60) || fallbackName,
    author: text(obj.author, 40),
    description: text(obj.description, 240),
    ...(game && { game }),
    pace: Number(minutes) > 0 && Number(sips) > 0 ? { minutes: int(minutes, 1, 240, 30), sips: int(sips, 1, 200, 20) } : null,
    rules,
  }
}

export const slug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ruleset'
