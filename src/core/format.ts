import type { GameEvent } from './types'

export function describeSips(n: number): string {
  const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`
  if (n < 20) return plural(n, 'sip')
  if (n === 20) return 'a full drink'
  const drinks = Math.floor(n / 20)
  const sips = n % 20
  const full = plural(drinks, 'full drink')
  return sips ? `${full} and ${plural(sips, 'sip')}` : full
}

export const fillMessage = (template: string, player: string, drink: string) =>
  template.replaceAll('{player}', player).replaceAll('{drink}', drink)

const FRACTIONS: Record<string, string> = { '0.5': '½', '0.75': '¾', '1.5': '1½' }
export const describeStrength = (n: number) => `${FRACTIONS[n] ?? n}×`

/** Drinks to one decimal: 27 sips -> "1.4". */
export const drinksFromSips = (sips: number) => String(Math.round((sips / 20) * 10) / 10)

/** How long the game has run, not counting breaks. */
export const played = (game: { startedAt: number; pausedAt?: number }, now: number) => (game.pausedAt ?? now) - game.startedAt

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export const names = (players: { name: string }[]) => players.map((p) => p.name).join(', ').replace(/, ([^,]*)$/, ' & $1')

/** A line of the history, which has no headline above it: says who drank what if the message does not. */
export function logLine(event: GameEvent, players: { id: string; name: string }[]): string {
  const drinkers = players.filter((p) => event.sips[p.id])
  if (!drinkers.length || /\d+ sips?\b|full drinks?\b/.test(event.message)) return event.message
  const message = event.message.replace(/[^.!?]$/, '$&.')
  if (event.kind !== 'glass' && new Set(drinkers.map((p) => event.sips[p.id])).size === 1) return `${message} ${headline(event, players, '')}.`
  return `${message} ${drinkers.map((p) => `${p.name}: ${describeSips(event.sips[p.id])}`).join(', ')}.`
}

/** The small line under the headline: only why, as the headline says who drinks and how much. */
export function reason(event: GameEvent, meId: string): string {
  const left = event.left?.[meId]
  if (!left) return event.reason ?? event.message
  const amount = describeSips(left)
  return `${event.message} ${amount[0].toUpperCase()}${amount.slice(1)} to go.`
}

/** The big line of an announcement: who drinks, and how much when it is the same for all of them. */
export function headline(event: GameEvent, players: { id: string; name: string }[], meId: string): string {
  if (event.kind === 'resume') return event.message.replace(/\.$/, '')
  if (event.kind === 'glass') {
    if (meId in event.sips) return 'Show your empty glass'
    const showing = players.filter((p) => p.id in event.sips)
    return `${names(showing)} ${showing.length === 1 ? 'shows' : 'show'} an empty glass`
  }
  const mine = event.sips[meId]
  if (mine) return `You drink ${describeSips(mine)}`
  const drinkers = players.filter((p) => event.sips[p.id])
  if (!drinkers.length) return 'Heads up'
  const amounts = new Set(drinkers.map((p) => event.sips[p.id]))
  const amount = amounts.size === 1 ? ` ${describeSips(event.sips[drinkers[0].id])}` : ''
  if (drinkers.length === players.length && players.length > 1) return `Everyone drinks${amount}`
  return `${names(drinkers)} ${drinkers.length === 1 ? 'drinks' : 'drink'}${amount}`
}
