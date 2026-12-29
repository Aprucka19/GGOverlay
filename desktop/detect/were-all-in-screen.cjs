/**
 * Reads the parts of the WE'RE ALL IN! window that say who is playing and who won. As in screen.cjs,
 * only the game's own window is captured, and pictures stay in memory on this machine.
 */
const { createOcr } = require('./screen.cjs')
const { sameSize } = require('./were-all-in.cjs')

const WINDOW = /^(WereAllIn|WE'RE ALL IN!?)$/i
/** Fractions of the window: x, y, width, height. */
const REGIONS = { header: [0.15, 0, 0.7, 0.2], winner: [0.2, 0.31, 0.6, 0.28], round: [0.9, 0, 0.1, 0.085] }

/** The game's lettering is white or a strong colour: everything else is blanked, leaving black on white. */
function lettering(image) {
  const { nativeImage } = require('electron')
  const pixels = image.toBitmap()
  for (let i = 0; i < pixels.length; i += 4) {
    const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
    const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
    pixels[i] = pixels[i + 1] = pixels[i + 2] = min > 225 || (max > 215 && max - min > 110) ? 0 : 255
  }
  return nativeImage.createFromBitmap(pixels, image.getSize())
}

const lines = (json, keep = (words) => words) => {
  const found = []
  for (const word of keep(JSON.parse(json || '[]'))) (found[word.l] ??= []).push(word.t)
  return found.filter(Boolean).map((words) => words.join(' '))
}

/** Reads one picture of the whole window. A region is read both as it is and as lettering only. */
async function readPicture(picture, ocr) {
  const size = picture.getSize()
  const frame = {}
  for (const [name, [x, y, w, h]] of Object.entries(REGIONS)) {
    const part = picture.crop({ x: Math.round(x * size.width), y: Math.round(y * size.height), width: Math.round(w * size.width), height: Math.round(h * size.height) })
    const keep = name === 'winner' ? sameSize : undefined
    frame[name] = [...lines(await ocr.recognise(lettering(part).toPNG()), keep), ...lines(await ocr.recognise(part.toPNG()), keep)]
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
