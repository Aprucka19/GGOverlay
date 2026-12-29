/**
 * The Minecraft: Java Edition source. Follows the chat in the game's own log and reports what
 * happens to this computer's player: `{ type, who, at, by? }`.
 *
 * Death messages do not say where someone died. Our server's add-on (integrations/minecraft) says
 * so in a second message right after; without it every death is an ordinary one.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { createParser } = require('./minecraft-log.cjs')
const { tail } = require('./tail.cjs')

const PLACE_MS = 1500
const LOOK_MS = 5000
const STARTED = /\]: Setting user: \w{1,16}\s*$/

/** Everywhere the official launcher and the popular others keep a game folder. */
function gameDirs(platform = process.platform, home = os.homedir(), env = process.env) {
  const data =
    platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : platform === 'win32' ? env.APPDATA ?? path.join(home, 'AppData', 'Roaming') : env.XDG_DATA_HOME ?? path.join(home, '.local', 'share')
  const official = platform === 'darwin' ? path.join(data, 'minecraft') : platform === 'win32' ? path.join(data, '.minecraft') : path.join(home, '.minecraft')
  const inside = (dir, ...sub) => {
    try {
      return fs.readdirSync(dir).flatMap((name) => (sub.length ? sub.map((s) => path.join(dir, name, s)) : [path.join(dir, name)]))
    } catch {
      return []
    }
  }
  // Folders chosen for single profiles in the official launcher.
  const chosen = ['launcher_profiles.json', 'launcher_profiles_microsoft_store.json'].flatMap((name) => {
    try {
      const { profiles } = JSON.parse(fs.readFileSync(path.join(official, name), 'utf8'))
      return Object.values(profiles ?? {}).map((p) => p.gameDir).filter((dir) => typeof dir === 'string' && path.isAbsolute(dir))
    } catch {
      return []
    }
  })
  return [
    official,
    ...chosen,
    ...inside(path.join(data, 'PrismLauncher', 'instances'), 'minecraft', '.minecraft'),
    ...inside(path.join(data, 'ModrinthApp', 'profiles')),
    ...inside(path.join(home, 'curseforge', 'minecraft', 'Instances')),
    ...inside(path.join(home, 'Documents', 'curseforge', 'minecraft', 'Instances')),
  ]
}

/** The log being written to most recently, whichever launcher started the game. */
function findLog(dirs) {
  let best = null
  for (const dir of dirs) {
    const file = path.join(dir, 'logs', 'latest.log')
    try {
      const at = fs.statSync(file).mtimeMs
      if (!best || at > best.at) best = { file, at }
    } catch {
      /* no game here */
    }
  }
  return best?.file ?? null
}

/**
 * The lines since the game was started, from the logs before this one. The game says who is playing only
 * as it starts, but begins a new log at midnight.
 */
function earlierLines(file) {
  const dir = path.dirname(file)
  let lines = []
  try {
    const older = fs
      .readdirSync(dir)
      .filter((name) => /^\d{4}-\d\d-\d\d-\d+\.log\.gz$/.test(name))
      .map((name) => ({ name, at: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, 5)
    for (const { name } of older) {
      lines = [...zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8').split(/\r?\n/), ...lines]
      const start = lines.findLastIndex((l) => STARTED.test(l))
      if (start >= 0) return lines.slice(start)
    }
  } catch {
    /* no older logs, or one still being packed */
  }
  return []
}

/** What about this game's own settings keeps its chat from being read, if anything. */
function unreadable(file) {
  try {
    const options = fs.readFileSync(path.join(path.dirname(file), '..', 'options.txt'), 'utf8')
    const language = /^lang:(\w+)/m.exec(options)?.[1]
    if (language && !/^en_(us|gb|au|ca|nz)$/i.test(language)) return "Set Minecraft's language to English, or deaths and achievements cannot be read."
    if (/^chatVisibility:2/m.test(options)) return "Turn chat on in Minecraft's Chat Settings, or deaths and achievements cannot be read."
  } catch {
    /* not started yet */
  }
  return ''
}

function createMinecraftSource({ dirs, emit, status = () => {}, identity = () => {}, debug = () => {}, onError = () => {}, placeMs = PLACE_MS, lookMs = LOOK_MS }) {
  const forced = process.env.GG_MINECRAFT_DIR
  const folders = () => dirs ?? (forced ? [forced] : gameDirs())
  let file = null
  let log = null
  let parser = createParser()
  let count = 0
  /** Achievements someone else in the world had before us, whether or not they use GGOverlay. */
  const taken = new Set()
  /** A death waiting to hear where it happened. */
  let fallen = null
  const session = Date.now().toString(36)
  const at = () => `${session}.${++count}`

  const settle = (nether) => {
    if (!fallen) return
    clearTimeout(fallen.timer)
    const { by } = fallen
    fallen = null
    emit({ type: nether ? 'nether-death' : 'death', who: 'me', at: at(), ...(by && { by }) })
  }

  /** Everyone's chat has the same order, so every computer agrees on who came first. */
  function remember(event) {
    if (event.type === 'advancement' && event.player !== parser.me) taken.add(`${event.world}|${event.title}`)
  }

  /** Takes in what an earlier log says, without reporting any of it. */
  function learn(lines) {
    for (const line of lines) parser.push(line).forEach(remember)
    return !!parser.me
  }

  function handle(event) {
    debug('log', JSON.stringify(event))
    const mine = event.player === parser.me
    if (event.type === 'death') {
      // The killer's own computer reports the murder.
      if (event.by && event.by === parser.me && !mine) emit({ type: 'murder', who: 'me', at: at() })
      if (!mine) return
      settle(false)
      fallen = { by: event.by, timer: setTimeout(() => settle(false), placeMs) }
    } else if (!mine) return
    else if (event.type === 'place') settle(event.nether)
    else if (event.type === 'advancement') {
      if (!taken.has(`${event.world}|${event.title}`)) emit({ type: 'first-advancement', who: 'me', at: event.title })
      if (event.title === 'Free the End') emit({ type: 'dragon-down', who: 'all', at: 'dragon' })
    }
  }

  function look() {
    const found = findLog(folders())
    // The last log may still have been being packed away.
    if (found && found === file && !parser.me && learn(earlierLines(found))) identity(parser.me)
    status(found ? unreadable(found) : 'Could not find Minecraft: Java Edition on this computer. Start the game once.')
    if (!found || found === file) return
    log?.close()
    file = found
    parser = createParser()
    if (!fs.readFileSync(file, 'utf8').split(/\r?\n/).some((l) => STARTED.test(l))) learn(earlierLines(file))
    let name = parser.me
    if (name) identity(name)
    log = tail(file, (line, old) => {
      const events = parser.push(line)
      if (parser.me && parser.me !== name) identity((name = parser.me))
      events.forEach(remember)
      if (!old) events.forEach(handle)
    }, { onError })
  }
  look()
  const timer = setInterval(() => {
    try {
      look()
    } catch (error) {
      onError(error)
    }
  }, lookMs)

  return {
    close() {
      clearInterval(timer)
      clearTimeout(fallen?.timer)
      log?.close()
    },
  }
}

module.exports = { createMinecraftSource, gameDirs, findLog, unreadable }
