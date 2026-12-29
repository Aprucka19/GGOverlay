import {
  BufferSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
} from 'mediabunny'
import { cardBoxes, type Box } from './cards'

/**
 * Makes one video of a saved game and the players' cameras: each camera in a bordered card down the
 * left side, with the player's name and drinks. Runs after the save, so nothing extra is drawn while
 * the game is being recorded.
 */

export interface Face {
  name: string
  /** An MP4 of the camera, ending at about the same moment as the game. */
  video: Uint8Array
  /** What the card says of their drinks, this many seconds before the clip ends. */
  drinks(before: number): string
}

const FPS = 30
const ACCENT = '#ffb020'

const open = (data: Uint8Array) => new Input({ formats: [MP4], source: new BufferSource(data) })

async function videoOf(data: Uint8Array) {
  const input = open(data)
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new Error('no picture')
  return { input, track, seconds: await input.computeDuration([track]) }
}

function drawCard(paint: OffscreenCanvasRenderingContext2D, box: Box, picture: CanvasImageSource | undefined, name: string, drinks: string) {
  const { x, y, w, h } = box
  const border = Math.max(2, Math.round(w / 90))
  const strip = Math.round(h * 0.17)
  const size = Math.round(strip * 0.68)
  const pad = Math.round(size * 0.45)
  paint.save()
  paint.beginPath()
  paint.roundRect(x, y, w, h, Math.round(w * 0.045))
  paint.clip()
  paint.fillStyle = '#181b25'
  paint.fillRect(x, y, w, h)
  if (picture) paint.drawImage(picture, x, y, w, h)
  paint.fillStyle = 'rgb(14 16 22 / .78)'
  paint.fillRect(x, y + h - strip, w, strip)
  paint.font = `700 ${size}px Rajdhani, system-ui, sans-serif`
  paint.textBaseline = 'middle'
  const middle = y + h - strip / 2
  paint.textAlign = 'right'
  paint.fillStyle = ACCENT
  paint.fillText(drinks, x + w - pad, middle)
  const room = w - paint.measureText(drinks).width - pad * 3
  paint.textAlign = 'left'
  paint.fillStyle = '#eef0f6'
  paint.fillText(name, x + pad, middle, room)
  paint.restore()
  paint.strokeStyle = ACCENT
  paint.lineWidth = border
  paint.beginPath()
  paint.roundRect(x, y, w, h, Math.round(w * 0.045))
  paint.stroke()
}

export async function compose(game: Uint8Array, faces: Face[]): Promise<Uint8Array> {
  const screen = await videoOf(game)
  const width = await screen.track.getDisplayWidth()
  const height = await screen.track.getDisplayHeight()
  const times = Array.from({ length: Math.round(screen.seconds * FPS) }, (_, i) => i / FPS)
  const pictures = new CanvasSink(screen.track, { poolSize: 2 }).canvasesAtTimestamps(times)

  const boxes = cardBoxes(width, height, faces.length)
  const cameras = await Promise.all(
    faces.map(async (face, i) => {
      const { track, seconds } = await videoOf(face.video)
      const sink = new CanvasSink(track, { width: boxes[i].w, height: boxes[i].h, fit: 'cover', poolSize: 2 })
      // Lined up by their ends: both stop when the clip was saved.
      const late = seconds - screen.seconds
      return sink.canvasesAtTimestamps(times.map((t) => Math.max(0, t + late)))
    }),
  )

  const canvas = new OffscreenCanvas(width, height)
  const paint = canvas.getContext('2d')!
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: 10_000_000, keyFrameInterval: 1 })
  output.addVideoTrack(video)

  const soundTrack = await screen.input.getPrimaryAudioTrack()
  const codec = await soundTrack?.getCodec()
  const sound = codec ? new EncodedAudioPacketSource(codec) : null
  if (sound) output.addAudioTrack(sound)
  await output.start()

  // The sound is copied as it is.
  if (sound && soundTrack) {
    let meta: EncodedAudioChunkMetadata | undefined = { decoderConfig: (await soundTrack.getDecoderConfig())! }
    for await (const packet of new EncodedPacketSink(soundTrack).packets()) {
      await sound.add(packet, meta)
      meta = undefined
    }
  }

  for (const time of times) {
    const picture = (await pictures.next()).value
    if (picture) paint.drawImage(picture.canvas, 0, 0, width, height)
    for (const [i, face] of faces.entries()) {
      const shot = (await cameras[i].next()).value
      drawCard(paint, boxes[i], shot?.canvas, face.name, face.drinks(screen.seconds - time))
    }
    await video.add(time, 1 / FPS)
  }
  await output.finalize()
  return new Uint8Array(output.target.buffer!)
}
