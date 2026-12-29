// Keeps one fault from ending the night: notes it in errors.log beside the settings (never sent
// anywhere), brings back a window whose page crashed, and keeps error boxes off the game.
const fs = require('node:fs')
const path = require('node:path')

const MAX_BYTES = 512 * 1024

function createLog(dir) {
  const file = path.join(dir, 'errors.log')
  return (...parts) => {
    const text = parts.map((p) => (p instanceof Error ? p.stack : String(p))).join(' ')
    console.warn(text)
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, `${file}.old`)
      fs.appendFileSync(file, `${new Date().toISOString()} ${text.slice(0, 4000)}\n`)
    } catch {
      /* nowhere to write it */
    }
  }
}

/** Says whether to try again: not when it has already failed `max` times within `ms`. */
function createLimit(max = 3, ms = 60_000) {
  let times = []
  return (now = Date.now()) => {
    times = [...times.filter((t) => now - t < ms), now]
    return times.length <= max
  }
}

module.exports = { createLog, createLimit }
