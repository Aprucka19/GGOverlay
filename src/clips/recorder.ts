import { BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny'
import { clipStart, trim, type Piece } from './buffer'

/**
 * Keeps the last half minute of a picture, and optionally sound, already compressed in memory, and
 * makes an MP4 of it when asked. The graphics card does the compressing where it can.
 */

export interface Recorder {
  /** The last 30 seconds as an MP4, or null if nothing has been recorded yet. */
  save(): Promise<Uint8Array | null>
  stop(): void
}

export interface RecorderOptions {
  video: MediaStreamTrack
  audio?: MediaStreamTrack
  fps: number
  bitrate: number
}

export const canRecord = () => typeof VideoEncoder !== 'undefined' && 'MediaStreamTrackProcessor' in globalThis

type Kept<C> = Piece & { chunk: C }

const now = () => Math.round(performance.now() * 1000)
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** Frames or sound from a track, one at a time. */
async function read<T>(track: MediaStreamTrack, take: (value: T) => void, stopped: () => boolean) {
  const reader = new (globalThis as any).MediaStreamTrackProcessor({ track }).readable.getReader()
  while (!stopped()) {
    const { value, done } = await reader.read()
    if (done) break
    take(value)
  }
  void reader.cancel().catch(() => {})
}

async function videoConfig(width: number, height: number, { fps, bitrate }: RecorderOptions): Promise<VideoEncoderConfig> {
  const base: VideoEncoderConfig = { codec: 'avc1.640032', width: even(width), height: even(height), framerate: fps, bitrate, avc: { format: 'avc' }, latencyMode: 'realtime' }
  const hardware: VideoEncoderConfig = { ...base, hardwareAcceleration: 'prefer-hardware' }
  if ((await VideoEncoder.isConfigSupported(hardware)).supported) return hardware
  // Without a hardware encoder, a smaller picture keeps the game playable.
  const shrink = Math.min(1, 720 / height)
  return { ...base, width: even(width * shrink), height: even(height * shrink), bitrate: Math.min(bitrate, 5_000_000) }
}

export function createRecorder(opts: RecorderOptions): Recorder {
  let over = false
  const video: Kept<EncodedVideoChunk>[] = []
  const audio: Kept<EncodedAudioChunk>[] = []
  let videoMeta: EncodedVideoChunkMetadata | undefined
  let audioMeta: EncodedAudioChunkMetadata | undefined
  let audioCodec: 'aac' | 'opus' = 'aac'
  const fault = (e: unknown) => console.warn('clip recorder', e)

  let encoder: VideoEncoder | null = null
  let starting = false
  let latest: VideoFrame | null = null
  let count = 0

  async function begin(frame: VideoFrame) {
    starting = true
    const config = await videoConfig(frame.displayWidth, frame.displayHeight, opts)
    if (over) return
    encoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig) videoMeta = meta
        video.push({ chunk, t: chunk.timestamp, key: chunk.type === 'key' })
        trim(video, chunk.timestamp)
      },
      error: fault,
    })
    encoder.configure(config)
  }

  void read<VideoFrame>(
    opts.video,
    (frame) => {
      latest?.close()
      latest = frame
      if (!starting) void begin(frame).catch(fault)
    },
    () => over,
  ).catch(fault)

  // A still screen sends no new frames, so the clock drives the pictures, not the source.
  const pump = setInterval(() => {
    if (!latest || encoder?.state !== 'configured' || encoder.encodeQueueSize > 4) return
    const frame = new VideoFrame(latest, { timestamp: now() })
    encoder.encode(frame, { keyFrame: count++ % opts.fps === 0 })
    frame.close()
  }, 1000 / opts.fps)

  let sound: AudioEncoder | null = null
  let soundStarting = false
  /** From the sound's own clock to ours. */
  let offset: number | null = null

  async function beginSound(data: AudioData) {
    soundStarting = true
    const base = { sampleRate: data.sampleRate, numberOfChannels: data.numberOfChannels, bitrate: 160_000 }
    let config: AudioEncoderConfig = { codec: 'mp4a.40.2', ...base }
    if (!(await AudioEncoder.isConfigSupported(config)).supported) {
      audioCodec = 'opus'
      config = { codec: 'opus', ...base }
    }
    if (over) return
    sound = new AudioEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig) audioMeta = meta
        offset ??= now() - chunk.timestamp
        const t = chunk.timestamp + offset
        audio.push({ chunk, t, key: true })
        trim(audio, t)
      },
      error: fault,
    })
    sound.configure(config)
  }

  if (opts.audio)
    void read<AudioData>(
      opts.audio,
      (data) => {
        if (!soundStarting) void beginSound(data).catch(fault)
        if (sound?.state === 'configured') sound.encode(data)
        data.close()
      },
      () => over,
    ).catch(fault)

  return {
    async save() {
      const end = now()
      const start = clipStart(video, end)
      if (start === null || !videoMeta) return null
      // Copied now: recording carries on while the file is written.
      const pictures = video.filter((p) => p.t >= start)
      const sounds = audio.filter((p) => p.t >= start)

      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
      const pictureSource = new EncodedVideoPacketSource('avc')
      output.addVideoTrack(pictureSource)
      const soundSource = sounds.length && audioMeta ? new EncodedAudioPacketSource(audioCodec) : null
      if (soundSource) output.addAudioTrack(soundSource)
      await output.start()

      const packet = (p: Kept<EncodedVideoChunk> | Kept<EncodedAudioChunk>) => EncodedPacket.fromEncodedChunk(p.chunk).clone({ timestamp: (p.t - start) / 1e6 })
      for (const [i, p] of pictures.entries()) await pictureSource.add(packet(p), i ? undefined : videoMeta)
      if (soundSource) for (const [i, p] of sounds.entries()) await soundSource.add(packet(p), i ? undefined : audioMeta)
      await output.finalize()
      return new Uint8Array(output.target.buffer!)
    },
    stop() {
      over = true
      clearInterval(pump)
      latest?.close()
      latest = null
      if (encoder?.state === 'configured') encoder.close()
      if (sound?.state === 'configured') sound.close()
      video.length = audio.length = 0
    },
  }
}
