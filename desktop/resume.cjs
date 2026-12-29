// What to put back after an update restarts the app: written just before it quits, read once on the
// way up. The room itself is saved by the page; this says whether to go straight back into it.
const fs = require('node:fs')
const path = require('node:path')

/** Older than this and it was not the update that reopened the app. */
const FRESH_MS = 10 * 60_000
const fileIn = (dir) => path.join(dir, 'after-update.json')

function save(dir, state, now = Date.now()) {
  fs.writeFileSync(fileIn(dir), JSON.stringify({ ...state, at: now }))
}

/** The saved state, or null. It counts once, so a crash cannot send anyone back in a loop. */
function take(dir, now = Date.now()) {
  try {
    const state = JSON.parse(fs.readFileSync(fileIn(dir), 'utf8'))
    fs.rmSync(fileIn(dir))
    return now - state.at < FRESH_MS ? { room: !!state.room, overlay: !!state.room && !!state.overlay, bounds: state.bounds } : null
  } catch {
    return null
  }
}

module.exports = { save, take }
