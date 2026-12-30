import { useEffect, useState } from 'preact/hooks'
import type { GameOptions } from '../core/rounds'
import type { Action, GameEvent, Ruleset } from '../core/types'
import { deriveRoom, newRoomCode } from '../net/crypto'
import { connectRelays } from '../net/relay'
import { desktop } from './desktop'
import { receiveSignal } from '../cams/bridge'
import type { ClipStatus } from '../clips/clips'
import { getClip, playClip, saveClip } from '../sounds/clips'
import { createSession, type Session, type SessionView } from '../net/session'
import { record, undo } from '../settings/history'
import { loadHistory, loadLastRoom, loadProfile, loadSettings, saveHistory, saveLastRoom, saveProfile, saveSettings, type Settings } from './store'

/** What any window needs to draw the game. The overlay window receives it from the main window. */
export interface AppState {
  code: string
  meId: string
  view: SessionView | null
  settings: Settings
  /** There is a settings change to take back. */
  canUndo: boolean
  /** What the main window is recording; missing until it has something to say. */
  clips?: ClipStatus
}

type Message =
  | { to: 'overlay'; state: AppState }
  | { to: 'main'; action?: Action; settings?: Partial<Settings>; hello?: true; sound?: string; undo?: true; clip?: true }

const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay'
const channel = new BroadcastChannel('ggoverlay-' + (new URLSearchParams(location.search).get('profile') ?? 'me'))

let history = loadHistory()
let state: AppState = { code: '', meId: loadProfile().id, view: null, settings: loadSettings(), canUndo: history.steps.length > 0 }
let session: Session | null = null
const listeners = new Set<(s: AppState) => void>()

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l(state))
  if (!isOverlay) channel.postMessage({ to: 'overlay', state } satisfies Message)
}

channel.onmessage = ({ data }: MessageEvent<Message>) => {
  if (isOverlay && data.to === 'overlay') {
    state = data.state
    listeners.forEach((l) => l(state))
  } else if (!isOverlay && data.to === 'main') {
    if (data.action) act(data.action)
    if (data.settings) updateSettings(data.settings)
    if (data.hello) set({})
    if (data.sound) void playSound(data.sound)
    if (data.undo) undoSettings()
    if (data.clip) pressClip()
  }
}
if (isOverlay) channel.postMessage({ to: 'main', hello: true } satisfies Message)

/** For code outside the interface that follows the room. */
export const getApp = () => state
export const watchApp = (listener: (s: AppState) => void) => void listeners.add(listener)
export const setClipStatus = (clips: ClipStatus) => set({ clips })

let clipPressed = () => {}
export const onClipPress = (handler: () => void) => void (clipPressed = handler)
/** Save the last 30 seconds. The main window does the recording. */
export function pressClip() {
  if (isOverlay) return channel.postMessage({ to: 'main', clip: true } satisfies Message)
  clipPressed()
}

export function useApp(): AppState {
  const [s, setS] = useState(state)
  useEffect(() => {
    listeners.add(setS)
    setS(state)
    return () => void listeners.delete(setS)
  }, [])
  return s
}

export function act(action: Action) {
  if (isOverlay) return channel.postMessage({ to: 'main', action } satisfies Message)
  if (action.type === 'profile') saveProfile({ ...loadProfile(), name: action.name, modifier: action.modifier })
  session?.act(action)
}

/** Host only: change this game's rules, and remember them for the next one. */
export function setGameOptions(options: GameOptions) {
  updateSettings({ game: options })
  act({ type: 'options', options })
}

export async function playSound(id: string) {
  if (isOverlay) return channel.postMessage({ to: 'main', sound: id } satisfies Message)
  const clip = await getClip(id)
  if (clip) session?.playSound(clip)
}

export function updateSettings(patch: Partial<Settings>) {
  if (isOverlay) return channel.postMessage({ to: 'main', settings: patch } satisfies Message)
  history = record(history, state.settings, patch, Date.now())
  commit({ ...state.settings, ...patch })
}

export function undoSettings() {
  if (isOverlay) return channel.postMessage({ to: 'main', undo: true } satisfies Message)
  const step = undo(history, state.settings)
  if (!step) return
  history = step.history
  commit(step.settings)
}

function commit(settings: Settings) {
  saveSettings(settings)
  saveHistory(history)
  set({ settings, canUndo: history.steps.length > 0 })
}

async function start(code: string, host: Parameters<typeof createSession>[0]['host']) {
  await disconnect()
  const keys = await deriveRoom(code)
  const { relays } = state.settings
  let savedRev = -1
  set({ code, view: null })
  desktop?.setInRoom(true)
  session = createSession({
    keys,
    host,
    profile: loadProfile(),
    version: __APP_VERSION__,
    sounds: { get: getClip, save: saveClip, play: (clip) => playClip(clip, state.settings.soundboard) },
    onSignal: receiveSignal,
    connect: (onData, onStatus) => connectRelays(relays, keys.topic, onData, onStatus),
    onChange(view) {
      // Remember the room so a refresh or crash can pick up where it left off.
      const rev = view.snap?.rev ?? -1
      if (rev !== savedRev || view.ended) {
        savedRev = rev
        saveLastRoom(view.ended ? null : { code, snap: view.isHost ? view.snap! : undefined, at: Date.now() })
      }
      // Nothing to show once the game is over.
      if (view.ended) {
        desktop?.setOverlay(false)
        desktop?.setInRoom(false)
      }
      set({ view })
    },
  })
  set({ view: session.view() })
}

export async function hostGame(ruleset: Ruleset) {
  await start(newRoomCode(), { ruleset })
  act({ type: 'options', options: state.settings.game })
}
export const joinGame = (code: string) => start(code, undefined)
export function resumeGame() {
  const room = loadLastRoom()
  if (room) return start(room.code, room.snap ? { resume: room.snap } : undefined)
}
// An update restarted the app: carry on in the same room, with the overlay as it was.
if (!isOverlay)
  void desktop?.resuming().then(async (was) => {
    if (!was?.room) return
    await resumeGame()
    if (was.overlay && state.code) desktop!.setOverlay(true)
  })
export const takeOver = () => session?.takeOver()
export const sendSignal = (data: unknown) => session?.signal(data)

export async function leave(end = false) {
  desktop?.setOverlay(false)
  await disconnect(end)
}

async function disconnect(end = false) {
  const old = session
  session = null
  if (old) {
    if (end) saveLastRoom(null)
    await old.close(end)
  }
  set({ code: '', view: null })
  desktop?.setInRoom(false)
}

/** Calls back once for each event that happens after this window started watching. */
export function useNewEvents(log: GameEvent[] | undefined, onEvent: (e: GameEvent) => void) {
  const [seen] = useState<{ seq: number | null }>({ seq: null })
  useEffect(() => {
    if (!log) {
      seen.seq = null
      return
    }
    const last = log.at(-1)?.seq ?? 0
    if (seen.seq !== null) log.filter((e) => e.seq > seen.seq!).forEach(onEvent)
    seen.seq = last
  }, [log?.at(-1)?.seq, !log])
}
