// Controls the Spotify app on this computer. No Spotify account, key or web request is involved.
// Playback control is macOS only, through AppleScript; the first call makes macOS ask to let
// GGOverlay control Spotify. Opening a shared Jam link works on every platform.
const { execFile } = require('node:child_process')

const SEP = '\u001f'

// Never `tell` Spotify unless it is running, or asking about it would launch it.
const script = (body) => `on run argv
  if application "Spotify" is not running then return "closed"
  tell application "Spotify"
    ${body}
  end tell
end run`

// Times come back as whole milliseconds: AppleScript writes decimals with the system's separator.
const READ = script(`if player state is stopped then return "stopped"
    set t to current track
    set d to (ASCII character 31)
    return (player state as text) & d & name of t & d & artist of t & d & album of t & d & (duration of t) & d & (round ((player position) * 1000)) & d & sound volume & d & artwork url of t`)

const COMMANDS = {
  playpause: 'playpause',
  next: 'next track',
  previous: 'previous track',
  seek: 'set player position to ((item 1 of argv) as integer) / 1000',
  volume: 'set sound volume to ((item 1 of argv) as integer)',
}

/** Turns the script's output into what the panel draws. */
function parse(output) {
  const text = output.replace(/\n$/, '')
  if (text === 'closed' || text === 'stopped') return { status: text }
  const [state, title, artist, album, duration, position, volume, art] = text.split(SEP)
  return {
    status: state === 'playing' ? 'playing' : 'paused',
    title,
    artist,
    album,
    durationMs: Number(duration),
    positionMs: Number(position),
    volume: Number(volume),
    art: /^https:\/\//.test(art) ? art : '',
  }
}

/** The AppleScript and argument for a request, or null if it is not one we allow. */
function request(name, value) {
  if (!Object.hasOwn(COMMANDS, name)) return null
  const needsValue = name === 'seek' || name === 'volume'
  let n = Math.round(Number(value))
  if (needsValue && !Number.isFinite(n)) return null
  n = Math.max(0, name === 'volume' ? Math.min(100, n) : n)
  return { source: script(COMMANDS[name]), args: needsValue ? [String(n)] : [] }
}

const osascript = (source, args = []) =>
  new Promise((resolve, reject) => {
    execFile('osascript', ['-e', source, ...args], { timeout: 8000 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr || error.message)) : resolve(stdout),
    )
  })

async function read() {
  try {
    return parse(await osascript(READ))
  } catch (e) {
    // -1743: the user said no to the automation prompt.
    return { status: /-1743/.test(e.message) ? 'denied' : 'error' }
  }
}

/** The Spotify Jam invite in a text, or null. The same rule as src/core/jam.ts. */
function jamLink(input) {
  if (typeof input !== 'string' || input.length > 4000) return null
  for (const word of input.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').split(/[\s<>"'“”‘’()[\]]+/)) {
    const url = invite(word.replace(/[.,;:!?…]+$/, '').replace(/^(?=(spotify\.link|open\.spotify\.com)\/)/i, 'https://'))
    if (url) return url
  }
  return null
}

function invite(link) {
  let url
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const ok =
    (url.hostname === 'spotify.link' && /^\/[A-Za-z0-9]{4,40}\/?$/.test(url.pathname)) ||
    (url.hostname === 'open.spotify.com' && /^\/socialsession\/[A-Za-z0-9_-]{8,100}\/?$/.test(url.pathname))
  return ok ? `https://${url.hostname}${url.pathname}` : null
}

function register(ipcMain, { shell, clipboard }) {
  ipcMain.handle('jam:open', async (_e, input) => {
    const url = jamLink(input)
    if (url) await shell.openExternal(url)
    return !!url
  })
  // Hands the page the clipboard only when it holds a Jam link.
  ipcMain.handle('jam:clipboard', async () => jamLink(await clipboard.readText()))
  if (process.platform !== 'darwin') return
  ipcMain.handle('spotify:read', read)
  ipcMain.handle('spotify:command', async (_e, name, value) => {
    const r = request(name, value)
    if (r) await osascript(r.source, r.args).catch(() => {})
    return read()
  })
}

module.exports = { register, read, parse, request, jamLink }
