import { getApp, onClipPress, sendSignal, setClipStatus, watchApp } from '../app/controller'
import { onSignal } from '../cams/bridge'
import { openCamera } from '../cams/camera'
import { newId } from '../core/rulesets'
import { desktopClips } from './desktop'
import { drinksLabel, noteSips, sipsAt, type Tally } from './cards'
import { compose } from './compose'
import { canRecord, createRecorder, type Recorder } from './recorder'
import { receiveFile, sendFile } from './transfer'

/**
 * Clips, run by the main window. A desktop player with recording on keeps the last 30 seconds of the
 * screen, what the computer plays (which is where friends' voices are) and their microphone. Friends
 * who agree keep the last 30 seconds of their own camera, and hand it over only when a clip is saved,
 * so nobody sees it while playing. The cameras are then drawn onto the game, so a clip is one video.
 */

export interface ClipStatus {
  /** This computer is keeping the last 30 seconds of the game. */
  recording: boolean
  /** My camera is being kept, for my clip or a friend's. */
  camera: boolean
  /** Names of friends who are recording. */
  others: string[]
  note: string
  /** What the system is not letting clips record, until it is put right. */
  problem: string
}
export const NO_CLIPS: ClipStatus = { recording: false, camera: false, others: [], note: '', problem: '' }

type Message =
  | { k: 'on' | 'off'; player: string }
  | { k: 'save'; player: string; id: string }
  | { k: 'coming'; player: string; to: string; id: string }
  | { k: 'offer' | 'answer'; player: string; to: string; id: string; sdp: string }

const CAMERA = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 24 } }
const ANNOUNCE_MS = 4000
const FORGET_MS = 13_000
const SAVE_GAP_MS = 5000
const WAIT_FOR_FRIENDS_MS = 60_000
/** How long friends have to say their camera is on its way, and how long it may then take. */
const SAY_SO_MS = 3000
const ARRIVE_MS = 45_000

/** One part of the recording, which is switched on and off as settings and friends change. */
function part(open: () => Promise<{ recorder: Recorder; close: () => void }>, failed: (e: Error) => void, changed: () => void) {
  let key = ''
  let running: { recorder: Recorder; close: () => void } | null = null
  let turn = 0
  const stop = () => {
    turn++
    running?.recorder.stop()
    running?.close()
    running = null
  }
  return {
    get recorder() {
      return running?.recorder
    },
    /** `next` names what is wanted; '' is off. A change starts it afresh. */
    want(next: string) {
      if (next === key) return
      key = next
      stop()
      if (!next) return
      const mine = turn
      open().then(
        (made) => {
          if (mine !== turn) return made.recorder.stop(), made.close()
          running = made
          changed()
        },
        (e: Error) => mine === turn && failed(e),
      )
    },
  }
}

const stopTracks = (...streams: (MediaStream | undefined)[]) => streams.forEach((s) => s?.getTracks().forEach((t) => t.stop()))

/** A moving picture and a tone, so tests never record the screen of whoever runs them. */
function testScreen() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
  const paint = canvas.getContext('2d')!
  const timer = setInterval(() => {
    paint.fillStyle = `hsl(${(performance.now() / 20) % 360} 70% 50%)`
    paint.fillRect(0, 0, canvas.width, canvas.height)
  }, 100)
  const audio = new AudioContext()
  const tone = audio.createOscillator()
  const out = audio.createMediaStreamDestination()
  tone.connect(out)
  tone.start()
  const stream = new MediaStream([...canvas.captureStream(30).getTracks(), ...out.stream.getTracks()])
  return { stream, close: () => (clearInterval(timer), void audio.close()) }
}

const NO_SCREEN = 'Your computer is not letting clips record the screen. Allow it in System Settings, then reopen GGOverlay.'
const NO_SOUND = 'Clips are recording without what your computer plays, so friends are not heard. Allow system audio recording in System Settings, then reopen GGOverlay.'

/** The system's own capture request, the only way a Mac hands over what it plays. */
async function displayStream() {
  const video = { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 30 } }
  // Older Macs cannot give the sound at all, and the picture alone is still worth having.
  const stream = await navigator.mediaDevices.getDisplayMedia({ video, audio: true }).catch(() => navigator.mediaDevices.getDisplayMedia({ video }))
  // A refused Mac hands over a sound track that has already ended, with no error.
  const silent = !stream.getAudioTracks().some((t) => t.readyState === 'live')
  stream.getAudioTracks().forEach((t) => t.readyState === 'ended' && stream.removeTrack(t))
  return { stream, close: () => {}, problem: silent ? NO_SOUND : '' }
}

async function screenStream(withMic: boolean) {
  const source = await desktopClips!.source(withMic)
  if (source === 'blocked') throw new Error(NO_SCREEN)
  if (source === 'display') return displayStream()
  if (source === 'test') return testScreen()
  if (!source) throw new Error('No screen to record.')
  const desktopOnly = { chromeMediaSource: 'desktop', chromeMediaSourceId: source }
  const stream = await navigator.mediaDevices.getUserMedia({
    // Chromium's own names, for capturing a screen and what the computer is playing.
    video: { mandatory: { ...desktopOnly, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 } } as MediaTrackConstraints,
    audio: desktopClips!.platform === 'win32' ? ({ mandatory: { chromeMediaSource: 'desktop' } } as MediaTrackConstraints) : false,
  })
  return { stream, close: () => {} }
}

async function openGame(withMic: boolean, report: (problem: string) => void) {
  const screen: { stream: MediaStream; close: () => void; problem?: string } = await screenStream(withMic)
  report(screen.problem ?? '')
  const mic = withMic ? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => undefined) : undefined
  // One track of sound: the computer's and the microphone's together.
  const mix = new AudioContext({ sampleRate: 48_000 })
  const out = mix.createMediaStreamDestination()
  out.channelCount = 2
  const heard = [screen.stream, mic].filter((s): s is MediaStream => !!s?.getAudioTracks().length)
  heard.forEach((s) => mix.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(out))
  await mix.resume()
  const recorder = createRecorder({ video: screen.stream.getVideoTracks()[0], audio: heard.length ? out.stream.getAudioTracks()[0] : undefined, fps: 30, bitrate: 10_000_000 })
  return {
    recorder,
    close: () => {
      stopTracks(screen.stream, mic)
      screen.close()
      void mix.close()
    },
  }
}

async function openOwnCamera(cameraId: string) {
  const stream = await openCamera(cameraId, CAMERA)
  const recorder = createRecorder({ video: stream.getVideoTracks()[0], fps: 24, bitrate: 1_200_000 })
  return { recorder, close: () => stopTracks(stream) }
}

const fileName = (name: string) => name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Player'
const pad = (n: number) => String(n).padStart(2, '0')
const folderName = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`

export function startClips() {
  if (!canRecord()) return
  /** Friends who are recording, and when each last said so. */
  const recording = new Map<string, number>()
  /** Clips I saved that friends' cameras may still arrive for. */
  const waiting = new Map<string, { stamp: string; coming: Set<string>; from: Set<string>; files: Map<string, Uint8Array>; made: boolean }>()
  /** Everyone's drink counts as they were, for the cards on a clip. */
  const tallies: Tally[] = []
  const sending = new Map<string, Awaited<ReturnType<typeof sendFile>>>()
  const answered = new Map<string, number>()
  let note = ''
  let noteTimer: ReturnType<typeof setTimeout> | undefined
  let announced = false
  let lastSaved = 0

  const send = (message: Message) => sendSignal({ clip: message })
  const players = () => getApp().view?.snap?.game.players ?? []
  const nameOf = (id: string) => players().find((p) => p.id === id)?.name
  const say = (text: string, forMs = 6000) => {
    note = text
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => ((note = ''), publish()), forMs)
    publish()
  }

  let problem = ''
  const report = (found: string) => ((problem = found), publish())
  const failed = (what: string) => (e: Error) => e.message === NO_SCREEN ? report(NO_SCREEN) : say(`Clips cannot use ${what} (${e.name === 'Error' ? e.message : e.name}).`, 15_000)
  let gameOptions = false
  const game = part(() => openGame(gameOptions, report), failed('the screen'), () => publish())
  let cameraId = ''
  const camera = part(() => openOwnCamera(cameraId), failed('your camera'), () => publish())

  let shown = ''
  function publish() {
    const others = [...recording.keys()].flatMap((id) => nameOf(id) ?? [])
    const status: ClipStatus = { recording: !!game.recorder, camera: !!camera.recorder, others, note, problem }
    const json = JSON.stringify(status)
    if (json === shown) return
    shown = json
    setClipStatus(status)
    desktopClips?.setArmed(status.recording)
  }

  function reconcile() {
    const app = getApp()
    const me = players().some((p) => p.id === app.meId)
    if (players().length) noteSips(tallies, performance.now(), Object.fromEntries(players().map((p) => [p.id, p.sips])))
    for (const [id, at] of recording) if (Date.now() - at > FORGET_MS || !nameOf(id)) recording.delete(id)
    const { clips, clipMic, clipCamera } = app.settings
    const wantGame = !!desktopClips && clips && me
    gameOptions = clipMic
    cameraId = app.settings.cameraId
    if (!wantGame) problem = ''
    game.want(wantGame ? `on ${clipMic}` : '')
    camera.want(clipCamera && me && (wantGame || recording.size) ? `on ${cameraId}` : '')
    if (wantGame && !announced) send({ k: 'on', player: app.meId })
    if (!wantGame && announced) send({ k: 'off', player: app.meId })
    announced = wantGame
    publish()
  }

  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
  // Named for whoever saved it too, as a shared folder gets clips from several people.
  const myName = () => fileName(nameOf(getApp().meId) ?? 'Me')
  const write = (file: string, data: Uint8Array) => desktopClips!.write(file, data)
  const cameraFile = (stamp: string, id: string) => `${stamp} ${myName()} - ${fileName(nameOf(id) ?? 'Friend')} camera.mp4`

  async function save() {
    const app = getApp()
    if (!game.recorder || Date.now() - lastSaved < SAVE_GAP_MS) return
    lastSaved = Date.now()
    const id = newId() + newId()
    const stamp = folderName(new Date())
    const clip = { stamp, coming: new Set<string>(), from: new Set<string>(), files: new Map<string, Uint8Array>(), made: false }
    waiting.set(id, clip)
    setTimeout(() => waiting.delete(id), WAIT_FOR_FRIENDS_MS)
    say('Saving clip…', 60_000)
    // Asked first, so every camera ends at about the same moment as the game.
    send({ k: 'save', player: app.meId, id })
    const savedAt = performance.now()
    try {
      const [screen, mine] = await Promise.all([game.recorder.save(), camera.recorder?.save()])
      if (!screen) return say('Nothing recorded yet. Try again in a few seconds.')

      await sleep(SAY_SO_MS)
      while (performance.now() - savedAt < ARRIVE_MS && [...clip.coming].some((p) => !clip.files.has(p))) await sleep(250)
      clip.made = true

      const cameras = new Map(clip.files)
      if (mine) cameras.set(app.meId, mine)
      // In the players' order, so everyone keeps the same place from clip to clip.
      const inOrder = players().filter((p) => cameras.has(p.id))
      const name = `${stamp} ${myName()}.mp4`
      const saved = (elsewhere: boolean, message = 'Clip saved') =>
        elsewhere ? say('Your clips folder is not there, so the clip is in Videos', 15_000) : say(message, message === 'Clip saved' ? 6000 : 15_000)
      try {
        const faces = inOrder.map((p) => ({
          name: p.name,
          video: cameras.get(p.id)!,
          drinks: (before: number) => drinksLabel(sipsAt(tallies, savedAt - before * 1000, p.id)),
        }))
        saved(await write(name, faces.length ? await compose(screen, faces) : screen))
      } catch (e) {
        // Better several files than a lost moment.
        console.warn('clip', e)
        const elsewhere = await write(name, screen)
        for (const p of inOrder) await write(cameraFile(stamp, p.id), cameras.get(p.id)!)
        saved(elsewhere, 'Clip saved, with the cameras as separate files')
      }
    } catch (e) {
      console.warn('clip', e)
      say('The clip could not be saved.', 15_000)
    }
  }

  async function heard(m: Message) {
    const app = getApp()
    // Only other people in this game.
    if (typeof m?.player !== 'string' || m.player === app.meId || !nameOf(m.player)) return
    if (m.k === 'on') {
      recording.set(m.player, Date.now())
      reconcile()
    } else if (m.k === 'off') {
      recording.delete(m.player)
      reconcile()
    } else if (m.k === 'save') {
      if (!app.settings.clipCamera || !recording.has(m.player) || !camera.recorder || typeof m.id !== 'string') return
      if (Date.now() - (answered.get(m.player) ?? 0) < SAVE_GAP_MS) return
      answered.set(m.player, Date.now())
      send({ k: 'coming', player: app.meId, to: m.player, id: m.id })
      const file = await camera.recorder.save()
      if (!file) return
      const to = m.player
      const link = await sendFile(app.settings.ice, file, (sdp) => send({ k: 'offer', player: app.meId, to, id: m.id, sdp }))
      sending.set(`${m.id} ${to}`, link)
      setTimeout(() => sending.delete(`${m.id} ${to}`), WAIT_FOR_FRIENDS_MS)
      say(`Your camera went into ${nameOf(to)}'s clip`)
    } else if ((m.k !== 'coming' && m.k !== 'answer' && m.k !== 'offer') || m.to !== app.meId) return
    else if (m.k === 'coming') waiting.get(m.id)?.coming.add(m.player)
    else if (m.k === 'answer') sending.get(`${m.id} ${m.player}`)?.accept(m.sdp)
    else {
      const clip = waiting.get(m.id)
      if (!clip || clip.from.has(m.player)) return
      clip.from.add(m.player)
      const from = m.player
      await receiveFile(
        app.settings.ice,
        m.sdp,
        (sdp) => send({ k: 'answer', player: app.meId, to: from, id: m.id, sdp }),
        (file) => {
          clip.files.set(from, file)
          // Too late to be drawn in: kept beside the clip.
          if (clip.made) void write(cameraFile(clip.stamp, from), file)
        },
      )
    }
  }

  onSignal((data: any) => data?.clip && void heard(data.clip).catch((e) => console.warn('clip', e)))
  onClipPress(() => void save())
  desktopClips?.onKey(() => void save())
  watchApp(reconcile)
  setInterval(() => {
    reconcile()
    if (announced) send({ k: 'on', player: getApp().meId })
  }, ANNOUNCE_MS)
  reconcile()
}
