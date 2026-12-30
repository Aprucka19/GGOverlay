/**
 * Reads the parts of the WE'RE ALL IN! window that say who is playing and who won. As in screen.cjs,
 * only the game's own window is captured, and pictures stay in memory on this machine.
 */
const { createOcr } = require('./screen.cjs')
const { sameSize, readHeader, WINNER } = require('./were-all-in.cjs')

const WINDOW = /^(WereAllIn|WE'RE ALL IN!?)$/i
/** Fractions of the window: x, y, width, height. */
const REGIONS = { header: [0.15, 0, 0.7, 0.2], winner: [0.2, 0.31, 0.6, 0.28], round: [0.9, 0, 0.1, 0.085] }

/** Turns a picture black where `keep` says so and white elsewhere. */
function mask(image, keep) {
  const { nativeImage } = require('electron')
  const pixels = image.toBitmap()
  for (let i = 0; i < pixels.length; i += 4) {
    const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
    const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
    const black = keep(max, min, i / 4)
    pixels[i] = pixels[i + 1] = pixels[i + 2] = black ? 0 : 255
  }
  return nativeImage.createFromBitmap(pixels, image.getSize())
}

/** The game's lettering is white or a strong colour. */
const lettering = (strong, spread) => (image) => mask(image, (max, min) => min > 225 || (max > strong && max - min > spread))

/** Its large lettering has a black outline: keep what the outlines close in, whatever its colour. */
function outlined(image) {
  const { width, height } = image.getSize()
  const pixels = image.toBitmap()
  const dark = new Uint8Array(width * height)
  for (let i = 0; i < dark.length; i++) dark[i] = Math.max(pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]) < 45 ? 1 : 0
  // Whatever can be reached from the edge without crossing something dark is outside every letter.
  const outside = new Uint8Array(width * height)
  const stack = []
  const reach = (i) => {
    if (!outside[i] && !dark[i]) (outside[i] = 1), stack.push(i)
  }
  for (let x = 0; x < width; x++) reach(x), reach((height - 1) * width + x)
  for (let y = 0; y < height; y++) reach(y * width), reach(y * width + width - 1)
  while (stack.length) {
    const i = stack.pop()
    const x = i % width
    if (x > 0) reach(i - 1)
    if (x < width - 1) reach(i + 1)
    if (i >= width) reach(i - width)
    if (i < dark.length - width) reach(i + width)
  }
  return mask(image, (max, min, i) => !dark[i] && !outside[i])
}

/**
 * How each region is prepared, as `[treatment, width]`: none of them reads everything. The winner's very
 * large name is only read once it has been made smaller.
 */
const as = (image) => image
const READS = {
  // The last one is for "Red Team", which is darker than the rest.
  header: [[lettering(215, 110)], [as], [lettering(150, 60), 1344]],
  winner: [[outlined, 576], [as, 576], [lettering(180, 70), 384]],
  round: [[lettering(215, 110)], [as]],
}

const lines = (json, keep = (words) => words) => {
  const found = []
  for (const word of keep(JSON.parse(json || '[]'))) (found[word.l] ??= []).push(word.t)
  return found.filter(Boolean).map((words) => words.join(' '))
}

/**
 * Text anywhere in the window with where it is, as fractions of it. A line is split at wide gaps, and
 * `boxed` says the text sits on black, as the names either side of VS do.
 */
function phrases(json, picture) {
  const { width, height } = picture.getSize()
  const pixels = picture.toBitmap()
  const dark = (x, y) => {
    const i = 4 * (Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x))))
    return Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 45
  }
  const found = []
  let last = null
  for (const w of JSON.parse(json || '[]')) {
    if (last && last.l === w.l && w.x - (last.x + last.w) < w.h * 1.5) {
      found[found.length - 1].words.push(w)
    } else found.push({ words: [w] })
    last = w
  }
  return found.map(({ words }) => {
    const [first, end] = [words[0], words[words.length - 1]]
    const [left, right, middle] = [first.x, end.x + end.w, first.y + first.h / 2]
    const around = [
      [left - first.h * 0.6, middle],
      [right + first.h * 0.6, middle],
      [(left + right) / 2, first.y - first.h * 0.35],
      [(left + right) / 2, first.y + first.h * 1.35],
    ]
    const boxed = around.filter(([x, y]) => dark(x, y)).length >= 3
    return { t: words.map((w) => w.t).join(' '), x: (left + right) / 2 / width, y: middle / height, boxed }
  })
}

/** Reads one picture of the whole window. */
async function readPicture(picture, ocr) {
  const size = picture.getSize()
  const frame = {}
  for (const [name, [x, y, w, h]] of Object.entries(REGIONS)) {
    const part = picture.crop({ x: Math.round(x * size.width), y: Math.round(y * size.height), width: Math.round(w * size.width), height: Math.round(h * size.height) })
    const keep = name === 'winner' ? sameSize : undefined
    frame[name] = []
    for (const [treat, width] of READS[name]) {
      const sized = width ? part.resize({ width, quality: 'best' }) : part
      frame[name].push(...lines(await ocr.recognise(treat(sized).toPNG()), keep))
    }
  }
  // Between minigames, look everywhere for who is on which team.
  if (!readHeader(frame.header) && !frame.winner.some((line) => WINNER.test(line))) {
    const whole = size.width > 1600 ? picture.resize({ width: 1600, quality: 'best' }) : picture
    frame.screen = phrases(await ocr.recognise(whole.toPNG()), whole)
    // White names in black boxes read best once only the white is left, and no one size reads them all.
    for (const [width, whitest] of [[1280, 190], [1600, 225]]) {
      const smaller = picture.resize({ width, quality: 'best' })
      const white = mask(smaller, (max, min) => min > whitest)
      const boxes = phrases(await ocr.recognise(white.toPNG()), smaller).filter((p) => p.boxed)
      frame.screen.push(...boxes.filter((b) => !frame.screen.some((p) => p.boxed && Math.abs(p.x - b.x) < 0.03 && Math.abs(p.y - b.y) < 0.02)))
    }
  }
  return frame
}

function createReader({ cacheDir, debug = () => {} }) {
  const { desktopCapturer, screen } = require('electron')
  const ocr = createOcr(cacheDir)
  return {
    /** null when there is no game window to read. */
    async frame() {
      const { size, scaleFactor } = screen.getPrimaryDisplay()
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) },
      })
      const source = sources.find((s) => WINDOW.test(s.name))
      if (!source || source.thumbnail.isEmpty()) return null
      const frame = await readPicture(source.thumbnail, ocr)
      if (frame.header.length || frame.winner.length) debug('screen', JSON.stringify(frame))
      return frame
    },
    close: ocr.close,
  }
}

module.exports = { createReader, readPicture, WINDOW }
