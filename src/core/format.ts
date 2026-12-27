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

/** Drinks to one decimal: 27 sips -> "1.4". */
export const drinksFromSips = (sips: number) => String(Math.round((sips / 20) * 10) / 10)

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** The big line of an announcement: who drinks, and how much when it is the same for all of them. */
export function headline(event: GameEvent, players: { id: string; name: string }[], meId: string): string {
  const mine = event.sips[meId]
  if (mine) return `You drink ${describeSips(mine)}`
  const drinkers = players.filter((p) => event.sips[p.id])
  if (!drinkers.length) return 'Heads up'
  const amounts = new Set(drinkers.map((p) => event.sips[p.id]))
  const amount = amounts.size === 1 ? ` ${describeSips(event.sips[drinkers[0].id])}` : ''
  if (drinkers.length === players.length && players.length > 1) return `Everyone drinks${amount}`
  return `${drinkers.map((p) => p.name).join(' & ')} ${drinkers.length === 1 ? 'drinks' : 'drink'}${amount}`
}
