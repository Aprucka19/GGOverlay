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
const { createParser } = require('./minecraft-log.cjs')
const { tail } = require('./tail.cjs')

const PLACE_MS = 1500
const LOOK_MS = 5000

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
  return [
    official,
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

function createMinecraftSource({ dirs, emit, status = () => {}, identity = () => {}, debug = () => {}, placeMs = PLACE_MS, lookMs = LOOK_MS }) {
  const forced = process.env.GG_MINECRAFT_DIR
  const folders = () => dirs ?? (forced ? [forced] : gameDirs())
  let file = null
  let log = null
  let parser = createParser()
  let count = 0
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
    else if (event.type === 'alone') emit({ type: 'nether-alone', who: 'me', at: at() })
    else if (event.type === 'advancement') {
      emit({ type: 'first-advancement', who: 'me', at: event.title })
      if (event.title === 'Free the End') emit({ type: 'dragon-down', who: 'all', at: 'dragon' })
    }
  }

  function look() {
    const found = findLog(folders())
    status(found ? '' : 'Could not find Minecraft: Java Edition on this computer. Start the game once.')
    if (!found || found === file) return
    log?.close()
    file = found
    parser = createParser()
    let name = ''
    log = tail(file, (line, old) => {
      const events = parser.push(line)
      if (parser.me !== name) identity((name = parser.me))
      if (!old) events.forEach(handle)
    })
  }
  look()
  const timer = setInterval(look, lookMs)

  return {
    close() {
      clearInterval(timer)
      clearTimeout(fallen?.timer)
      log?.close()
    },
  }
}

module.exports = { createMinecraftSource, gameDirs, findLog }
