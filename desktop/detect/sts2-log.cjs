/**
 * Turns Slay the Spire 2's godot.log into events, one line at a time. Pure: no files, no timers.
 *
 * Lines look like "[INFO] Player 7656... using potion WEAK_POTION (...)". The game flushes the
 * log on every line, so it can be followed live. Player ids are only used to tell "me" from
 * "mate" and never leave this module's callers as anything else.
 *
 * Returns a list of `{ type, player?, at, n? }`. Types that a rule can be bound to:
 *   death, potion, rest-heal, outvoted   (player = game player id)
 *   elite-down, boss-down, run-end       (no player: the whole table)
 * Signals for the source that owns the other inputs (save file, screen):
 *   combat-start, combat-won, enemy-move, relic-contest, run-start
 *
 * A single-player run logs only the [INFO] lines: no positions, turns or campfire choices.
 */

const PICK = /Executing action: NetPickRelicAction for player (\d+) index (-?\d+)/
const PICKED = /picked relic at index (-?\d+): (RELIC\.[A-Z0-9_]+)/
const VOTE = /Player vote changed for (\d+): .*->(?:MapVote \(gen: (\d+) coord: \((\d+), (\d+)\)\)|null)/
const MOVE = /Executing action: MoveToMapCoordAction \d+ MapCoord \((\d+), (\d+)\)/
const LOCATION = /Run location changed to act (\d+) coord \((\d+), (\d+)\)/
const LOCAL = /(?:Our player id: |user:\/\/steam\/)(\d{6,})/
const POTION = /\[INFO\] Player (\d+) using potion ([A-Z0-9_]+)/
const REST = /Rest site option index \d+ chosen for player (\d+) with success True\. Option: HEAL\b/
const DIED = /\[INFO\] Player (\d+) died, doing death handling/
const ENCOUNTER = /Creating NCombatRoom with mode=ActiveCombat encounter=([A-Z0-9_]+?)\.?$/
// The last to fall gets no "died" line: losing the encounter is the only sign.
const LOST = /has lost to encounter ENCOUNTER\./
const ENEMY_MOVE = /\[INFO\] Monster [A-Z0-9_]+ performing move /
const WON = /has won against encounter ENCOUNTER\.([A-Z0-9_]+?)\.(?: |$)/

function createParser() {
  let localId = null
  let at, encounter, step, votes, picks, relics, contested
  let abandoned, discarded // an old run thrown away from the main menu: not something that happened tonight
  const counts = new Map()
  const count = (key) => {
    counts.set(key, (counts.get(key) ?? 0) + 1)
    return counts.get(key)
  }

  /** Nothing of a room outlives it. */
  function enter(place) {
    at = place
    votes = new Map()
    picks = new Map() // player -> index, for the current chest
    relics = new Map() // index -> relic id
    contested = new Set()
  }
  /** Nor anything of a run, except who we are. */
  function forget() {
    enter('0.0.0')
    counts.clear()
    encounter = ''
    step = 0
    abandoned = discarded = false
  }
  forget()

  function push(line) {
    let m
    if ((m = LOCAL.exec(line))) localId = m[1]

    if ((m = LOCATION.exec(line))) {
      const next = `${m[1]}.${m[2]}.${m[3]}`
      if (next !== at) enter(next)
      return []
    }
    if (line.includes('Embarking on a ')) {
      forget()
      return [{ type: 'run-start', at }]
    }
    if ((m = POTION.exec(line))) return [{ type: 'potion', player: m[1], at, n: count(`potion:${at}:${m[1]}`) }]
    if ((m = REST.exec(line))) return count(`rest:${at}:${m[1]}`) === 1 ? [{ type: 'rest-heal', player: m[1], at }] : []
    // Logged again for pets and revives, so once per player per room.
    if ((m = DIED.exec(line))) return died(m[1])
    // Giving up is logged as a loss, but nobody died.
    if (line.includes('Abandoning an in-progress run')) abandoned = true
    if (/Abandoning .*run from main menu/.test(line)) abandoned = discarded = true
    if (LOST.test(line)) return abandoned ? [] : died(localId ?? '1')

    if ((m = VOTE.exec(line))) {
      const [, player, gen, col, row] = m
      // A single-player run logs no location, only the vote, which is the move itself.
      if (player === '1' && gen !== undefined) enter(`s${++step}.${col}.${row}`)
      // Its votes never count as split. They must not linger either: this parser outlives the run and the log.
      if (player === '1') return []
      if (gen === undefined) votes.delete(player)
      else votes.set(player, { gen, coord: `${col},${row}` })
      return []
    }
    if ((m = MOVE.exec(line))) {
      const chosen = `${m[1]},${m[2]}`
      // Votes are numbered by move; only this move's count.
      const latest = Math.max(...[...votes.values()].map((v) => +v.gen))
      const cast = [...votes].filter(([, v]) => +v.gen === latest)
      votes = new Map()
      if (new Set(cast.map(([, v]) => v.coord)).size < 2) return []
      const to = `${at.split('.')[0]}.${m[1]}.${m[2]}`
      return cast.filter(([, v]) => v.coord !== chosen).map(([player]) => ({ type: 'outvoted', player, at: to }))
    }

    if ((m = PICK.exec(line))) {
      if (+m[2] >= 0) picks.set(m[1], +m[2])
      else picks.delete(m[1])
      return contest()
    }
    if ((m = PICKED.exec(line))) {
      relics.set(+m[1], m[2])
      return contest()
    }

    if ((m = ENCOUNTER.exec(line))) {
      encounter = m[1]
      return [{ type: 'combat-start', at }]
    }
    if ((m = WON.exec(line))) {
      const won = m[1] || encounter
      if (count(`won:${at}:${won}`) > 1) return []
      const events = [{ type: 'combat-won', at }]
      if (won.endsWith('_ELITE')) events.push({ type: 'elite-down', at })
      if (won.endsWith('_BOSS')) events.push({ type: 'boss-down', at })
      return events
    }
    if (ENEMY_MOVE.test(line)) return [{ type: 'enemy-move', at }]
    if (line.includes('Saved run history:')) {
      const ended = { type: 'run-end', at }
      const old = discarded
      forget()
      return old ? [] : [ended]
    }
    return []
  }

  function died(player) {
    return count(`death:${at}:${player}`) === 1 ? [{ type: 'death', player, at }] : []
  }

  /** Two players on the same chest slot means rock-paper-scissors. Reported once per slot. */
  function contest() {
    for (const [index, relic] of relics) {
      const players = [...picks].filter(([, i]) => i === index).map(([p]) => p)
      if (players.length < 2 || contested.has(index)) continue
      contested.add(index)
      return [{ type: 'relic-contest', relic, players, at }]
    }
    return []
  }

  return {
    push,
    /** Single-player runs call the only player "1". */
    isMe: (player) => player === localId || player === '1',
    get localId() {
      return localId
    },
  }
}

module.exports = { createParser }
