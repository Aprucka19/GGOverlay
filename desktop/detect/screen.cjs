/**
 * Reads text from a strip of the screen. Screenshots stay in memory on this machine: they are
 * cropped, handed to a local recogniser over a pipe and dropped. Nothing is written or sent.
 *
 * The prototype only has a recogniser for macOS (Apple's Vision, built from ocr.swift on first
 * use, which needs the Xcode command line tools).
 */
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

function createOcr(cacheDir) {
  const binary = path.join(cacheDir, 'gg-ocr')
  const source = path.join(__dirname, 'ocr.swift')
  let child = null
  let building = null
  const waiting = []

  const build = () =>
    (building ??= new Promise((resolve, reject) => {
      if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs >= fs.statSync(source).mtimeMs) return resolve()
      // A packaged app keeps the source inside app.asar, which swiftc cannot open.
      const copy = `${binary}.swift`
      fs.mkdirSync(cacheDir, { recursive: true })
      fs.writeFileSync(copy, fs.readFileSync(source))
      execFile('swiftc', ['-O', copy, '-o', binary], (error) => (error ? reject(error) : resolve()))
    }))

  function start() {
    child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'ignore'] })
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

/** `region` is in fractions of the primary display, so it holds at any resolution. */
function createScreenReader({ cacheDir, region }) {
  const { desktopCapturer, screen } = require('electron')
  const ocr = createOcr(cacheDir)
  return {
    async text() {
      const { size, scaleFactor } = screen.getPrimaryDisplay()
      const width = Math.round(size.width * scaleFactor)
      const height = Math.round(size.height * scaleFactor)
      const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } })
      if (!source || source.thumbnail.isEmpty()) return ''
      const got = source.thumbnail.getSize()
      const crop = source.thumbnail.crop({
        x: Math.round(region.x * got.width),
        y: Math.round(region.y * got.height),
        width: Math.round(region.w * got.width),
        height: Math.round(region.h * got.height),
      })
      return ocr.recognise(crop.toPNG())
    },
    close: ocr.close,
  }
}

module.exports = { createScreenReader, createOcr }
