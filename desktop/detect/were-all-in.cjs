/**
 * WE'RE ALL IN! says nothing about who wins a minigame in its log, so its window is read instead.
 *
 * A 1v1 keeps "name vs name" at the top while it is played, and shows WINNER with a name when a round
 * or the whole minigame is won. Some minigames are first to a number and others most points on a timer,
 * so scores are not counted: the winner is whoever was on the last WINNER screen before the names at the
 * top stayed away. The log is read only for this player's own name.
 */
const os = require('node:os')
const path = require('node:path')
const { tail } = require('./tail.cjs')

const EVERY_MS = 1000
/** The names come back within a few seconds if the minigame is still going. */
const OVER_MS = 12_000
/** A WINNER screen longer than this after the names belongs to something else, such as the whole night. */
const LINKED_MS = 20_000

const WINNER = /w\s?[iey1!l]{1,2}nner/i
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** 1 for the same name, 0 for nothing in common. */
function similarity(a, b) {
  const [x, y] = [plain(a), plain(b)]
  if (!x || !y) return 0
  let row = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const next = [i]
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    row = next
  }
  return 1 - row[y.length] / Math.max(x.length, y.length)
}

const trim = (s) => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** The two sides and the minigame, from the strip at the top. Teams are not followed. */
function readHeader(lines = []) {
  let names = null
  let scored = ''
  let bare = ''
  for (const line of lines) {
    const versus = /^(.+?)[^A-Za-z0-9]+v[s5]{1,2}(?![A-Za-z])[^A-Za-z0-9]*(.+)$/i.exec(line)
    if (versus && !names) {
      const sides = [trim(versus[1]), trim(versus[2])]
      if (sides.every((s) => s && !/\bteam\b|[&,]/i.test(s))) names = sides
      continue
    }
    // "3 - Jumping Through Hoops - 0", or the title alone on its line with the score under it.
    scored ||= /-\s*([A-Za-z][A-Za-z' ]{3,}?)\s*-/.exec(line)?.[1] ?? ''
    if (/^[A-Za-z][A-Za-z' ]{3,}$/.test(line.trim()) && !/\bv[s5]\b/i.test(line)) bare ||= line.trim()
  }
  return names && { names, title: scored || bare }
}

/** WINNER and the name under it are large: smaller words are name tags and signs in the world behind. */
function sameSize(words) {
  const banner = words.find((w) => WINNER.test(w.t))
  return banner ? words.filter((w) => w.h >= banner.h * 0.6) : words
}

const count = (votes, key) => votes.set(key, (votes.get(key) ?? 0) + 1)
const top = (votes) => [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]

/**
 * Follows one screen reading after another. A frame is `{ header, winner, round }`, each the lines read
 * from that part of the window. `me` gives this player's name in the game, or '' while unknown.
 */
function createMatch({ emit, me, debug = () => {} }) {
  let game = null
  let won = null

  const fresh = () => ({ sides: [new Map(), new Map()], titles: new Map(), rounds: new Map(), seen: 0 })

  function finish() {
    const names = game.sides.map(top)
    const side = top(won.votes)
    const [winner, loser] = [names[side], names[1 - side]]
    const mine = me()
    const who = mine && similarity(mine, loser) >= 0.7 ? 'me' : mine && similarity(mine, winner) >= 0.7 ? 'mate' : 'other'
    const found = { type: 'duel-loss', who, player: who === 'me' ? mine : loser, at: `${top(game.rounds) ?? ''}:${(top(game.titles) ?? '').toLowerCase().replace(/[^a-z]+/g, '-')}` }
    debug('minigame over', winner, 'beat', loser)
    game = won = null
    emit(found)
  }

  return {
    feed(frame, now) {
      const header = readHeader(frame.header)
      if (header) {
        // Still being played: that winner only took a round. After a long silence it is a new minigame.
        won = null
        if (!game || now - game.seen > LINKED_MS) game = fresh()
        game.seen = now
        header.names.forEach((name, i) => count(game.sides[i], name))
        if (header.title) count(game.titles, header.title)
      }
      if (!game) return
      const round = (frame.round ?? []).map((l) => /^\s*(\d{1,2})\s*\//.exec(l)?.[1]).find(Boolean)
      if (round && now - game.seen < 3000) count(game.rounds, round)

      const lines = frame.winner ?? []
      if (!header && lines.some((l) => WINNER.test(l)) && (won || now - game.seen <= LINKED_MS)) {
        won ??= { votes: new Map(), seen: now }
        won.seen = now
        const names = game.sides.map(top)
        const scores = names.map((name) => Math.max(0, ...lines.map((l) => similarity(l.replace(WINNER, ''), name))))
        const side = scores[0] > scores[1] ? 0 : 1
        if (scores[side] >= 0.5 && scores[side] - scores[1 - side] >= 0.2) count(won.votes, side)
      }
      if (won && now - won.seen >= OVER_MS) {
        if (won.votes.size) finish()
        else game = won = null
      }
    },
  }
}

/** Where the game keeps its log, which is where it says who is playing. */
const logFile = () => path.join(os.homedir(), 'AppData', 'LocalLow', 'Blast Furnace Games', 'WereAllIn', 'Player.log')

function createWereAllInSource({ emit, status, identity, debug, onError = () => {}, cacheDir, log: file = logFile(), reader }) {
  if (process.platform !== 'win32' && !reader) {
    status('Reading the game only works on Windows so far. Report minigames by hand.')
    return { close() {} }
  }
  let me = ''
  const log = tail(
    file,
    (line) => {
      const named = /^Initialized for player (.+?)\s*$/.exec(line)
      if (named && named[1] !== me) identity((me = named[1]))
    },
    { onError },
  )
  const screen = reader ?? require('./were-all-in-screen.cjs').createReader({ cacheDir, debug })
  const match = createMatch({ emit, me: () => me, debug })
  let closed = false
  let timer
  const look = async () => {
    const started = Date.now()
    try {
      const frame = await screen.frame()
      if (closed) return
      // No window to read is normal while the game starts, or while it is minimised.
      status(frame ? '' : 'Cannot see the game window. Keep the game open, not minimised.')
      if (frame) match.feed(frame, started)
    } catch (error) {
      if (closed) return
      status('Could not read the game window. Report minigames by hand.')
      debug('screen failed', error?.message ?? String(error))
      onError(error)
    }
    timer = setTimeout(look, Math.max(100, EVERY_MS - (Date.now() - started)))
  }
  look()

  return {
    close() {
      closed = true
      clearTimeout(timer)
      log.close()
      screen.close()
    },
  }
}

module.exports = { createWereAllInSource, createMatch, readHeader, sameSize, similarity }
