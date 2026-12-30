/**
 * Reads text from a strip of one game's window, never the rest of the screen, so it works while
 * the game is covered and sees nothing else. Captures stay in memory on this machine: they are
 * cropped, handed to a local recogniser over a pipe and dropped. Nothing is written or sent.
 *
 * The recogniser is Apple's Vision on macOS (built from ocr.swift on first use, which needs the Xcode
 * command line tools), and the one built into Windows (ocr.ps1).
 */
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

function createOcr(cacheDir) {
  const windows = process.platform === 'win32'
  const binary = path.join(cacheDir, 'gg-ocr')
  const source = path.join(__dirname, 'ocr.swift')
  let child = null
  let building = null
  const waiting = []

  const build = () =>
    (building ??= new Promise((resolve, reject) => {
      if (windows) {
        // PowerShell cannot run a script from inside app.asar either.
        fs.mkdirSync(cacheDir, { recursive: true })
        fs.writeFileSync(`${binary}.ps1`, fs.readFileSync(path.join(__dirname, 'ocr.ps1')))
        return resolve()
      }
      if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs >= fs.statSync(source).mtimeMs) return resolve()
      // A packaged app keeps the source inside app.asar, which swiftc cannot open.
      const copy = `${binary}.swift`
      fs.mkdirSync(cacheDir, { recursive: true })
      fs.writeFileSync(copy, fs.readFileSync(source))
      execFile('swiftc', ['-O', copy, '-o', binary], (error) => (error ? reject(error) : resolve()))
    }))

  function start() {
    child = windows
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', `${binary}.ps1`], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
      : spawn(binary, [], { stdio: ['pipe', 'pipe', 'ignore'] })
    let out = ''
    child.stdout.on('data', (chunk) => {
      const lines = (out + chunk).split('\n')
      out = lines.pop()
      for (const line of lines) waiting.shift()?.(line)
    })
    child.on('exit', () => {
      child = null
      for (const resolve of waiting.splice(0)) resolve('')
    })
    child.stdin.on('error', () => {})
  }

  return {
    async recognise(png) {
      await build()
      if (!child) start()
      const header = Buffer.alloc(4)
      header.writeUInt32BE(png.length)
      return new Promise((resolve) => {
        waiting.push(resolve)
        child.stdin.write(Buffer.concat([header, png]))
      })
    },
    close: () => child?.kill(),
  }
}

/** `window` matches the game window's title; `region` is in fractions of that window. */
function createScreenReader({ cacheDir, window, region, debug = () => {} }) {
  const { desktopCapturer, screen } = require('electron')
  const ocr = createOcr(cacheDir)
  return {
    async text() {
      const started = Date.now()
      const { size, scaleFactor } = screen.getPrimaryDisplay()
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) },
      })
      const source = sources.find((s) => window.test(s.name))
      if (!source || source.thumbnail.isEmpty()) {
        debug('screen', 'no game window')
        return ''
      }
      const got = source.thumbnail.getSize()
      const crop = source.thumbnail.crop({
        x: Math.round(region.x * got.width),
        y: Math.round(region.y * got.height),
        width: Math.round(region.w * got.width),
        height: Math.round(region.h * got.height),
      })
      const png = crop.toPNG()
      const captured = Date.now()
      const text = await ocr.recognise(png)
      // Only the numbers: the strip can also show player names.
      debug('screen', `capture ${captured - started}ms, read ${Date.now() - captured}ms,`, text.match(/\d+\s*\/\s*\d+/g)?.join(' ') ?? 'no HP')
      return text
    },
    close: ocr.close,
  }
}

module.exports = { createScreenReader, createOcr }
