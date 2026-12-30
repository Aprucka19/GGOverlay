/**
 * WE'RE ALL IN! says nothing about who wins a minigame in its log, so its window is read instead.
 *
 * A 1v1 keeps "name vs name" at the top while it is played, and shows WINNER with a name when a round
 * or the whole minigame is won. Some minigames are first to a number and others most points on a timer,
 * so scores are not counted: the winner is whoever was on the last WINNER screen before the names at the
 * top stayed away. A free-for-all says "Free For All!" at the top and names its winner the same way.
 *
 * A team minigame says "Red Team vs Cyan Team" and names the winning colour. Who is on a team is picked up
 * before it starts: from the line-up either side of VS, from the list of a team's members on the betting
 * screen, and from "You are on the Red Team!". Only players one of those put on the losing side are
 * charged, since some sit a minigame out.
 *
 * The log is read only for who is in the game.
 */
const os = require('node:os')
const path = require('node:path')
const { tail } = require('./tail.cjs')

const EVERY_MS = 1000
/** The names come back within a few seconds if the minigame is still going. */
const OVER_MS = 12_000
/** A WINNER screen longer than this after the names belongs to something else, such as the whole night. */
const LINKED_MS = 20_000

const WINNER = /[wm]\s?[iey1!lrf]{0,2}n{1,2}[eé][rk]/i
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

const FREE_FOR_ALL = /free\W*for\W*a[l1i!]{2}/i
const trim = (s) => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

const COLOURS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink']

/** The team colour a slightly misread word means, or ''. */
function colourOf(word) {
  const [best] = COLOURS.map((c) => [c, similarity(c, word)]).sort((a, b) => b[1] - a[1])
  return best[1] >= 0.6 ? best[0] : ''
}
const teamsIn = (line) => [...line.matchAll(/([A-Za-z]+)\W*Team/gi)].map((m) => colourOf(m[1])).filter(Boolean)

/**
 * The two teams of "Red Team vs Cyan Team", which often reads in pieces: a team at the start of a line is
 * the left one, and a team after the "v" of "vs" the right one.
 */
function versusTeams(lines) {
  const sides = ['', '']
  for (const line of lines.map((l) => l.normalize('NFD').replace(/\p{M}/gu, ''))) {
    for (const match of line.matchAll(/([A-Za-z]+)\W*Team/gi)) {
      // "vseCyan" is the "vs" run into the colour.
      const ending = COLOURS.find((c) => match[1].toLowerCase().endsWith(c))
      const colour = ending ?? colourOf(match[1])
      if (!colour) continue
      const before = line.slice(0, match.index) + (ending ? match[1].slice(0, -ending.length) : '')
      if (/v/i.test(before)) sides[1] ||= colour
      else if (!/[A-Za-z]/.test(before)) sides[0] ||= colour
    }
  }
  return sides[0] && sides[1] && sides[0] !== sides[1] ? sides : null
}

/** Who is playing and which minigame, from the strip at the top. */
function readHeader(lines = []) {
  const banner = lines.findIndex((l) => FREE_FOR_ALL.test(l))
  if (banner >= 0) {
    const title = lines.slice(banner + 1).find((l) => !FREE_FOR_ALL.test(l) && /^[A-Za-z][A-Za-z' ]{3,}$/.test(l.trim()))
    return { kind: 'ffa', names: [], title: title?.trim() ?? '' }
  }
  const teams = versusTeams(lines)
  if (teams) {
    const title = lines.find((l) => !/te.m|\bv/i.test(l) && /[A-Za-z]{4}/.test(l))
    return { kind: 'team', names: teams, title: trim((title ?? '').replace(/[^A-Za-z' ]+/g, ' ')) }
  }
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
  return names && { kind: 'duel', names, title: scored || bare }
}

/** A name from the roster that a piece of text is, or ''. Short names leave less room for slips. */
function known(text, roster) {
  // "ll" often reads as a capital U.
  const read = [text, text.replace(/U/g, 'll')]
  const [best] = roster.map((name) => [name, Math.max(...read.map((r) => similarity(name, r)))]).sort((a, b) => b[1] - a[1])
  if (!best) return ''
  const length = plain(best[0]).length
  return best[1] >= (length <= 3 ? 0.65 : length <= 6 ? 0.75 : 0.7) ? best[0] : ''
}

/**
 * What a screen between minigames says about teams. `phrases` are pieces of text with where they are, as
 * fractions of the window.
 */
function readLineUp(phrases = [], roster = []) {
  const found = phrases.map((p) => ({ ...p, name: known(p.t, roster) })).filter((p) => p.name)
  if (!phrases.some((p) => /on\s*(win|loss)/i.test(p.t))) {
    // The line-up: names in black boxes either side of the middle. A spinning box stacks several.
    const boxed = found.filter((p) => p.boxed && p.y > 0.15 && p.y < 0.75 && Math.abs(p.x - 0.5) > 0.08)
    // The same box read by two passes is one box, not a stack.
    const once = boxed.filter((a, i) => !boxed.slice(0, i).some((b) => a.name === b.name && Math.abs(a.x - b.x) <= 0.08 && Math.abs(a.y - b.y) <= 0.05))
    const boxes = once.filter((a) => once.every((b) => a === b || Math.abs(a.x - b.x) > 0.08 || Math.abs(a.y - b.y) > 0.05))
    return boxes.some((p) => p.x < 0.5) && boxes.some((p) => p.x > 0.5) ? { boxes } : null
  }
  const shown = phrases
    .filter((p) => p.y > 0.85)
    .flatMap((p) => p.t.split(/\W+/))
    .map((word) => word.toLowerCase())
    .find((word) => COLOURS.includes(word))
  const mine = phrases.map((p) => /you\W*are\W*on\W*the\W*([a-z]+)\W*team/i.exec(p.t)?.[1]).find(Boolean)
  const members = found.filter((p) => p.x < 0.4 && p.y > 0.15 && p.y < 0.6).map((p) => p.name)
  return { colour: shown, members, mine: mine ? colourOf(mine) : '' }
}

const noTeams = () => ({ sides: [[], []], colours: {}, mine: '' })
const join = (a, b) => [...new Set([...a, ...b])]
function addLineUp(teams, seen) {
  if (seen.sides) teams.sides = teams.sides.map((side, i) => join(side, seen.sides[i]))
  if (seen.colour) teams.colours[seen.colour] = join(teams.colours[seen.colour] ?? [], seen.members)
  if (seen.mine) teams.mine = seen.mine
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
 * from that part of the window. `me` gives this player's name in the game, or '' while unknown, and
 * `roster` the names of everyone in it, as far as the log has said.
 */
function createMatch({ emit, me, roster = () => [], debug = () => {} }) {
  let game = null
  let won = null
  /** Teams read since the last minigame, for the one about to start. */
  let ahead = noTeams()
  /** The boxed names of the last two readings. */
  let boxes = []

  const fresh = (kind) => ({ kind, sides: [new Map(), new Map()], titles: new Map(), rounds: new Map(), teams: noTeams(), seen: 0 })

  const isMe = (name) => !!me() && similarity(me(), name) >= 0.7
  const others = () => roster().filter((name) => !isMe(name))

  function finish() {
    const at = `${top(game.rounds) ?? ''}:${(top(game.titles) ?? '').toLowerCase().replace(/[^a-z]+/g, '-')}`
    const found = []
    const mateIfAlone = (beat) => (beat && others().length <= 1 ? 'mate' : 'other')
    if (game.kind === 'ffa') {
      const winner = top(won.votes)
      // "The teammate" only if there is nobody else it could be.
      const only = others().length === 1 && similarity(others()[0], winner) >= 0.7
      const who = isMe(winner) ? 'me' : only ? 'mate' : 'other'
      found.push({ type: 'ffa-win', who, player: who === 'me' ? me() : winner, at })
    } else if (game.kind === 'team') {
      const names = game.sides.map(top)
      const side = top(won.votes)
      const members = (i) => {
        const { sides, colours, mine } = game.teams
        // Left of VS is the left team of the header, unless the betting screen showed it the other way.
        const fits = (side, team) => side.filter((n) => colours[names[team]]?.includes(n)).length
        const turned = fits(sides[0], 1) + fits(sides[1], 0) > fits(sides[0], 0) + fits(sides[1], 1)
        return new Set([...sides[turned ? 1 - i : i], ...(colours[names[i]] ?? []), ...(mine === names[i] && me() ? [me()] : [])].map((n) => (isMe(n) ? me() : n)))
      }
      const winners = members(side)
      for (const loser of members(1 - side)) {
        if (winners.has(loser)) continue
        const who = isMe(loser) ? 'me' : mateIfAlone(winners.has(me()))
        found.push({ type: 'duel-loss', who, player: loser, at })
      }
    } else {
      const names = game.sides.map(top)
      const side = top(won.votes)
      const [winner, loser] = [names[side], names[1 - side]]
      const who = isMe(loser) ? 'me' : mateIfAlone(isMe(winner))
      found.push({ type: 'duel-loss', who, player: who === 'me' ? me() : loser, at })
    }
    debug('minigame over', JSON.stringify(found))
    game = won = null
    found.forEach(emit)
  }

  /** The name under WINNER, as the game spells it where the log has said who is here. */
  function winnerName(lines) {
    const read = lines.map((l) => trim(l.replace(WINNER, ''))).filter((l) => l.length >= 2 && !/\b(bet|loser|team)\b/i.test(l))
    let best = ['', 0.6]
    for (const name of [me(), ...roster()].filter(Boolean))
      for (const line of read) if (similarity(line, name) >= best[1]) best = [name, similarity(line, name)]
    return best[0] || read.sort((a, b) => b.length - a.length)[0]
  }

  function vote(lines) {
    if (game.kind === 'team') {
      const names = game.sides.map(top)
      const side = lines.flatMap(teamsIn).map((c) => names.indexOf(c)).find((i) => i >= 0)
      if (side !== undefined) count(won.votes, side)
      return
    }
    if (game.kind === 'ffa') {
      const name = winnerName(lines)
      if (name) count(won.votes, name)
      return
    }
    const names = game.sides.map(top)
    const scores = names.map((name) => Math.max(0, ...lines.map((l) => similarity(l.replace(WINNER, ''), name))))
    const side = scores[0] > scores[1] ? 0 : 1
    if (scores[side] >= 0.5 && scores[side] - scores[1 - side] >= 0.2) count(won.votes, side)
  }

  return {
    feed(frame, now) {
      const header = readHeader(frame.header)
      if (header) {
        // Still being played: that winner only took a round. After a long silence it is a new minigame.
        won = null
        if (!game || game.kind !== header.kind || now - game.seen > LINKED_MS) game = fresh(header.kind)
        addLineUp(game.teams, { sides: ahead.sides, mine: ahead.mine })
        for (const [colour, members] of Object.entries(ahead.colours)) addLineUp(game.teams, { colour, members })
        ahead = noTeams()
        game.seen = now
        header.names.forEach((name, i) => count(game.sides[i], name))
        if (header.title) count(game.titles, header.title)
      } else {
        // The wheel picking the next minigame: whatever was read about teams is out of date.
        if (frame.screen?.some((p) => /next\s*up/i.test(p.t))) ahead = noTeams()
        const seen = readLineUp(frame.screen, [...new Set([me(), ...roster()].filter(Boolean))])
        if (seen?.boxes) {
          // Only a name that has stayed where it was since the last reading has stopped spinning.
          const still = seen.boxes.filter((a) => boxes.flat().some((b) => a.name === b.name && Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02))
          const sides = [still.filter((p) => p.x < 0.5), still.filter((p) => p.x > 0.5)].map((side) => side.map((p) => p.name))
          addLineUp(ahead, { sides: sides.map((side, i) => side.filter((n) => !sides[1 - i].includes(n))) })
        } else if (seen) addLineUp(ahead, seen)
        boxes = seen?.boxes ? [...boxes.slice(-1), seen.boxes] : []
      }
      if (!game) return
      const round = (frame.round ?? []).map((l) => /^\s*(\d{1,2})\s*\//.exec(l)?.[1]).find(Boolean)
      if (round && now - game.seen < 3000) count(game.rounds, round)

      const lines = frame.winner ?? []
      if (!header && lines.some((l) => WINNER.test(l)) && (won || now - game.seen <= LINKED_MS)) {
        won ??= { votes: new Map(), seen: now }
        won.seen = now
        vote(lines)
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
  const roster = new Set()
  const log = tail(
    file,
    (line) => {
      const named = /^Initialized for player (.+?)\s*$/.exec(line)
      if (named && named[1] !== me) identity((me = named[1]))
      if (/^Joining lobby |^Setting page from Start to HostConfig/.test(line)) roster.clear()
      const present = /^REPORTED STEAM NAME: (.+?)\s*$/.exec(line)
      if (present) roster.add(present[1])
    },
    { onError },
  )
  const screen = reader ?? require('./were-all-in-screen.cjs').createReader({ cacheDir, debug })
  const match = createMatch({ emit, me: () => me, roster: () => [...roster], debug })
  let closed = false
  let timer
  const look = async () => {
    const started = Date.now()
    let spinning = false
    try {
      const frame = await screen.frame()
      if (closed) return
      // No window to read is normal while the game starts, or while it is minimised.
      status(frame ? '' : 'Cannot see the game window. Keep the game open, not minimised.')
      if (frame) match.feed(frame, started)
      spinning = !!frame?.screen && !!readLineUp(frame.screen, [...new Set([me, ...roster])])?.boxes
    } catch (error) {
      if (closed) return
      status('Could not read the game window. Report minigames by hand.')
      debug('screen failed', error?.message ?? String(error))
      onError(error)
    }
    // The line-up only holds still for about a second.
    timer = setTimeout(look, Math.max(100, (spinning ? 300 : EVERY_MS) - (Date.now() - started)))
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

module.exports = { createWereAllInSource, createMatch, readHeader, readLineUp, sameSize, similarity, WINNER }
