/**
 * The Slay the Spire 2 source: follows the game's log, reads the run save beside it and,
 * if allowed, reads HP off the screen. Emits `{ type, who: 'me' | 'mate' | 'all', at }`.
 *
 * A machine reports what happens to its own player. Things only the co-op host's save records
 * (curses, flawless fights, lost throws) can also be reported for the teammate, when `mates`
 * is on; the game engine counts an event once however many machines report it.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createParser } = require('./sts2-log.cjs')
const { readSave, newCurses, newHeals, flawless, contestLosers } = require('./sts2-save.cjs')
const { createHitWatcher, parseHp } = require('./hp.cjs')
const { tail } = require('./tail.cjs')

const TABLE = new Set(['elite-down', 'boss-down', 'run-end'])
const FROM_LOG = new Set(['death', 'potion', 'rest-heal', 'outvoted'])
/** The top bar, where HP is drawn as "55/70". */
const HP_REGION = { x: 0, y: 0, w: 0.45, h: 0.14 }
const WINDOW = /slay the spire 2/i
const CONTEST_MS = 5 * 60_000
/** The game saves just before it logs a won fight; an older save is from another run or another night. */
const SAVED_MS = 30_000

function userDir(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'SlayTheSpire2')
  if (platform === 'win32') return path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'SlayTheSpire2')
  return path.join(env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'SlayTheSpire2')
}

/** The newest run save under this account, modded or not. */
function findSave(dir, localId) {
  const found = []
  const account = localId ? path.join(dir, 'steam', localId) : path.join(dir, 'default', '1')
  for (const root of [account, path.join(account, 'modded')])
    for (const profile of ['profile1', 'profile2', 'profile3'])
      for (const name of ['current_run_mp.save', 'current_run.save']) {
        const file = path.join(root, profile, 'saves', name)
        try {
          found.push({ file, mtime: fs.statSync(file).mtimeMs })
        } catch {
          /* not this one */
        }
      }
  return found.sort((a, b) => b.mtime - a.mtime)[0] ?? null
}

function createSts2Source({ dir = userDir(), mates = false, screenReader = null, emit, status = () => {}, debug = () => {}, onError = () => {} }) {
  let parser = createParser()
  let save = null
  let saveSeen = ''
  let savedAt = 0
  let judged = '' // the fight whose damage was last looked at
  let contests = []

  const who = (player) => (parser.isMe(player) ? 'me' : 'mate')
  function out(event) {
    if (TABLE.has(event.type)) return emit({ type: event.type, who: 'all', at: event.at })
    const subject = who(event.player)
    // Everyone's log shows the same things, so each machine only speaks for itself there.
    if (subject === 'mate' && (FROM_LOG.has(event.type) || !mates)) return
    emit({ type: event.type, who: subject, at: event.n > 1 ? `${event.at}#${event.n}` : event.at })
  }

  /** Reads the save if it changed. `quiet` only takes a baseline. */
  function checkSave(quiet) {
    const found = findSave(dir, parser.localId)
    if (!found) return null
    const stamp = `${found.file}:${found.mtime}`
    if (stamp !== saveSeen) {
      let next
      try {
        next = readSave(fs.readFileSync(found.file, 'utf8'))
      } catch {
        return save // caught mid-write: the next look gets it
      }
      saveSeen = stamp
      savedAt = found.mtime
      if (!quiet) {
        newCurses(save, next).forEach(out)
        // Co-op logs campfire choices; taking them from the save too would count them twice.
        if (found.file.endsWith('current_run.save')) newHeals(save, next).forEach(out)
      }
      save = next
    }
    contests = contests.filter((contest) => {
      if (Date.now() - contest.since > CONTEST_MS) return false
      const losers = contestLosers(save, contest)
      losers?.forEach(out)
      return !losers
    })
    return save
  }

  const hits =
    screenReader &&
    createHitWatcher({
      // For testing against the game, where a 20 HP hit is hard to arrange.
      threshold: Number(process.env.GG_DETECT_HIT) || 20,
      read: async () => {
        try {
          const hp = parseHp(await screenReader.text())
          status(hp === null ? 'Could not find HP on screen. Is the game in front?' : '')
          return hp
        } catch (error) {
          status('Could not read the game window. Allow Screen Recording for GGOverlay in System Settings, then restart it.')
          debug('screen failed', error?.message ?? String(error))
          return null
        }
      },
      onHit: ({ lost }) => {
        debug('hit', lost)
        emit({ type: 'big-hit', who: 'me', at: `${room}#${++hitCount}` })
      },
    })

  let room = ''
  let hitCount = 0
  function handle(event) {
    debug('log', event.type, event.at)
    if (event.type === 'combat-start') {
      room = event.at
      hits?.start()
    } else if (event.type === 'enemy-move') {
      room = event.at // detection may have been switched on mid-fight
      return hits?.enemyMove()
    }

    if (['combat-won', 'death', 'run-end'].includes(event.type)) hits?.stop()

    if (event.type === 'combat-won') {
      checkSave()
      // Only trust HP figures from a save written for this fight.
      const fight = save && `${save.run}:${save.floors}`
      if (save && fight !== judged && Date.now() - savedAt < SAVED_MS) flawless(save, event.at).forEach(out)
      judged = fight
    } else if (event.type === 'relic-contest') contests.push({ ...event, since: Date.now() })
    else if (event.type !== 'combat-start' && event.type !== 'run-start') out(event)
  }

  const file = path.join(dir, 'logs', 'godot.log')
  const log = tail(
    file,
    (line, old) => {
      const events = parser.push(line)
      if (!old) events.forEach(handle)
    },
    {
      // The game was started again.
      onRestart: () => {
        parser = createParser()
        contests = []
        hits?.stop()
      },
      onError,
    },
  )
  checkSave(true)
  let missing = false
  const timer = setInterval(() => {
    try {
      checkSave()
      if (missing === !fs.existsSync(file)) return
      missing = !missing
      status(missing ? "Could not find the game's log on this computer. Start the game once." : '')
    } catch (error) {
      onError(error)
    }
  }, 1000)

  return {
    close() {
      clearInterval(timer)
      log.close()
      hits?.close()
      screenReader?.close()
    },
  }
}

module.exports = { createSts2Source, userDir, findSave, HP_REGION, WINDOW }
