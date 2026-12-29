/**
 * What the run save adds to the log: curses, HP lost per room and who holds which relic.
 * The game writes it between rooms and before a won fight is logged. In co-op only the host's
 * machine writes it, so none of this is available to the player who joined. Pure.
 */

// The game's CurseCardPool in v0.111.1, minus Ascender's Bane, which every high run starts with.
const CURSES = new Set(
  ('BAD_LUCK CLUMSY CURSE_OF_THE_BELL DEBT DECAY DOUBT ENTHRALLED FOLLY GREED GUILTY INJURY NORMALITY ' +
    'POOR_SLEEP REGRET SHAME SPORE_MIND WRITHE').split(' ').map((n) => `CARD.${n}`),
)

/** Reduces a save (JSON text) to what we compare. Player ids come out as strings. */
function readSave(text) {
  // Steam ids are too big for a JS number.
  const save = JSON.parse(text.replace(/("(?:net_id|player_id)"\s*:\s*)(\d+)/g, '$1"$2"'))
  const floor = save.map_point_history?.at(-1)?.at(-1)
  const floors = (save.map_point_history ?? []).flatMap((act, a) => act.map((f, i) => ({ id: `${a}.${i}`, stats: f.player_stats ?? [] })))
  return {
    run: save.start_time,
    floors: floors.length,
    players: (save.players ?? []).map((p) => ({
      id: String(p.net_id),
      curses: (p.deck ?? []).map((c) => c.id).filter((id) => CURSES.has(id)),
      relics: (p.relics ?? []).map((r) => r.id),
      heals: floors.filter((f) => f.stats.some((s) => String(s.player_id) === String(p.net_id) && s.rest_site_choices?.includes('HEAL'))).map((f) => f.id),
      damageTaken: floor?.player_stats?.find((s) => String(s.player_id) === String(p.net_id))?.damage_taken,
    })),
  }
}

/** One `curse` event per curse card that was not in the deck at the last look. */
function newCurses(before, after) {
  if (!before) return []
  // The first save of a run can come after its opening room, which may have given a curse already.
  // Further in, a different run is an old one being continued, and its curses are old too.
  if (before.run !== after.run) {
    if (after.floors > 1 || !(after.run > before.run)) return []
    before = { players: [] }
  }
  const events = []
  for (const player of after.players) {
    const had = [...(before.players.find((p) => p.id === player.id)?.curses ?? [])]
    const seen = new Map()
    for (const card of player.curses) {
      const n = (seen.get(card) ?? 0) + 1
      seen.set(card, n)
      const i = had.indexOf(card)
      if (i >= 0) had.splice(i, 1)
      else events.push({ type: 'curse', player: player.id, at: `${card}.${n}`, detail: card })
    }
  }
  return events
}

/** One `rest-heal` per campfire rested at since the last look. For runs whose log does not say. */
function newHeals(before, after) {
  if (!before || before.run !== after.run) return []
  return after.players.flatMap((player) => {
    const had = before.players.find((p) => p.id === player.id)?.heals ?? []
    return player.heals.filter((f) => !had.includes(f)).map((f) => ({ type: 'rest-heal', player: player.id, at: `floor${f}` }))
  })
}

/** Players who came through the fight just won without losing HP. */
const flawless = (save, at) => save.players.filter((p) => p.damageTaken === 0).map((p) => ({ type: 'flawless', player: p.id, at }))

/** Once the save shows who got a contested relic, everyone else who wanted it lost the throw. */
function contestLosers(save, contest) {
  const winner = contest.players.find((id) => save.players.find((p) => p.id === id)?.relics.includes(contest.relic))
  return winner ? contest.players.filter((id) => id !== winner).map((player) => ({ type: 'rps-loss', player, at: contest.at })) : null
}

module.exports = { CURSES, readSave, newCurses, newHeals, flawless, contestLosers }
