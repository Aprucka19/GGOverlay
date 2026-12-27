/** Whether a game's process is up, so others can see if a player is actually connected to it. */
const { execFile } = require('node:child_process')

const COMMANDS = {
  darwin: ['ps', ['-Ac', '-o', 'comm=']],
  linux: ['ps', ['-e', '-o', 'comm=']],
  win32: ['tasklist', ['/FO', 'CSV', '/NH']],
}

/** `names` are process names by platform; Linux cuts them to 15 characters. */
function listed(output, names, platform) {
  const wanted = names.map((n) => (platform === 'linux' ? n.slice(0, 15) : n).trim().toLowerCase())
  return output.split('\n').some((line) => {
    const name = platform === 'win32' ? line.split('","')[0].replace(/^"/, '') : line.trim()
    return wanted.includes(name.toLowerCase())
  })
}

/** Calls `report(true | false)` at once and whenever it changes. */
function watchRunning(names, report, { everyMs = 5000, platform = process.platform } = {}) {
  const command = COMMANDS[platform]
  let last
  let closed = false
  const look = () => {
    const forced = process.env.GG_DETECT_RUNNING
    const found = (running) => {
      if (closed || running === last) return
      last = running
      report(running)
    }
    if (forced) return found(forced === '1')
    if (command) execFile(...command, { maxBuffer: 4 << 20 }, (error, out) => !error && found(listed(String(out), names, platform)))
  }
  look()
  const timer = setInterval(look, everyMs)
  return () => {
    closed = true
    clearInterval(timer)
  }
}

module.exports = { watchRunning, listed }
