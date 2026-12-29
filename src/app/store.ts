import { DEFAULT_OPTIONS, type GameOptions } from '../core/rounds'
import { newId, sanitizeRuleset } from '../core/rulesets'
import type { Layouts } from '../overlay/layout'
import type { Ruleset } from '../core/types'
import { DEFAULT_RELAYS } from '../net/relay'
import type { Profile, Snapshot } from '../net/session'
import { NO_HISTORY, type History } from '../settings/history'

const params = new URLSearchParams(location.search)
/** `?profile=x` keeps separate data, to try several players in one browser. */
const PREFIX = `gg.${params.get('profile') ?? 'me'}.`

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(PREFIX + key, JSON.stringify(value))

export function loadProfile(): Profile {
  const saved = read<Profile | null>('profile', null)
  if (saved?.id) return saved
  const fresh = { id: newId() + newId(), name: '', modifier: 1 }
  write('profile', fresh)
  return fresh
}
export const saveProfile = (p: Profile) => write('profile', p)

export interface Stored {
  id: string
  ruleset: Ruleset
}
export const loadLibrary = () =>
  read<Stored[]>('library', []).flatMap((s) => {
    try {
      return [{ id: s.id, ruleset: sanitizeRuleset(s.ruleset) }]
    } catch {
      return []
    }
  })
export function saveToLibrary(ruleset: Ruleset, id?: string): string {
  const list = loadLibrary()
  // Saving a set with the same name replaces it, so pulling an update does not pile up copies.
  const existing = list.find((s) => s.id === id) ?? (id ? undefined : list.find((s) => s.ruleset.name === ruleset.name))
  const key = existing?.id ?? id ?? newId()
  write('library', [{ id: key, ruleset }, ...list.filter((s) => s.id !== key)])
  return key
}
export const removeFromLibrary = (id: string) => write('library', loadLibrary().filter((s) => s.id !== id))

export interface Settings {
  /** Per-game overlay arrangements; the fields below are the manual one. */
  layouts: Layouts
  corner: 'tl' | 'tr' | 'bl' | 'br'
  offsetX: number
  offsetY: number
  scale: number
  opacity: number
  accent: string
  compact: boolean
  /** Overlay panel size before scaling; height 0 means as tall as its content. */
  width: number
  height: number
  sound: boolean
  /** Soundboard volume, 0 to 1. */
  soundboard: number
  /** Wake the overlay by shaking the mouse over it. */
  wiggle: boolean
  /** Drink cameras: off, see the others, or also send mine while I owe a drink. */
  cameras: 'off' | 'watch' | 'share'
  /** Which camera to send, by its id on this device; '' is the system's default. */
  cameraId: string
  /** Keep the last 30 seconds of my game, to save as a clip (desktop). */
  clips: boolean
  clipMic: boolean
  /** Let a friend's clip have my camera, which stays on while they record. */
  clipCamera: boolean
  /** STUN and TURN servers for the cameras. */
  ice: RTCIceServer[]
  /** Camera tile width in pixels, and the strip's opacity in the overlay. */
  camSize: number
  /** The widest the strip at the top of a designed game's overlay may grow to fit everyone. */
  stripMax: number
  camOpacity: number
  /** How much of the screen a meeting takes over the game: 0 tucked in a corner, 3 all of it. */
  meetingSize: number
  /** Announcements: seconds on screen, and their size in the overlay. */
  popupSeconds: number
  popupScale: number
  /** How far the Spotify skip buttons jump. */
  skipSeconds: number
  /** The game rules to start with when this device hosts. */
  game: GameOptions
  relays: string[]
  /** Extra ruleset sources: URLs of an index.json or GitHub repositories. */
  sources: string[]
}
const relayOverride = params.get('relays')?.split(',')
export const defaults: Settings = {
  layouts: {},
  corner: 'tr',
  offsetX: 16,
  offsetY: 16,
  scale: 1,
  opacity: 0.85,
  accent: '#ffb020',
  compact: false,
  width: 300,
  height: 0,
  sound: true,
  soundboard: 0.7,
  wiggle: true,
  cameras: 'off',
  cameraId: '',
  clips: false,
  clipMic: true,
  clipCamera: false,
  ice: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  camSize: 212,
  stripMax: 1200,
  camOpacity: 1,
  meetingSize: 1,
  popupSeconds: 10,
  popupScale: 1,
  skipSeconds: 15,
  game: DEFAULT_OPTIONS,
  relays: DEFAULT_RELAYS,
  sources: [],
}
export const loadSettings = (): Settings => {
  const s = { ...defaults, ...read<Partial<Settings>>('settings', {}) }
  return relayOverride ? { ...s, relays: relayOverride } : s
}
/** Smallest, largest and step of each adjustable number. */
export const LIMITS = {
  camSize: [96, 320, 4],
  stripMax: [700, 1900, 20],
  camOpacity: [0.3, 1, 0.05],
  meetingSize: [0, 3, 1],
  popupSeconds: [3, 30, 1],
  popupScale: [0.5, 1.6, 0.05],
  skipSeconds: [5, 60, 5],
  soundboard: [0, 1, 0.05],
} as const

export const loadHistory = () => read<History>('history', NO_HISTORY)
export const saveHistory = (h: History) => write('history', h)

/** Sizes and positions of everything on the overlay back to how they shipped. */
export const resetLayout = (s: Settings): Settings => {
  const { layouts, corner, offsetX, offsetY, width, height, scale, camSize, stripMax, meetingSize, popupScale } = defaults
  return { ...s, layouts, corner, offsetX, offsetY, width, height, scale, camSize, stripMax, meetingSize, popupScale }
}

/** Looks and timing back to how they shipped. Choices about cameras, hosted games and connections stay. */
export const resetSettings = ({ cameras, cameraId, clips, clipMic, clipCamera, game, relays, sources, ice }: Settings): Settings => ({ ...defaults, cameras, cameraId, clips, clipMic, clipCamera, game, relays, sources, ice })
export const saveSettings = (s: Settings) => write('settings', s)

export interface LastRoom {
  code: string
  /** Set when we were hosting, so the game can be resumed with its scores. */
  snap?: Snapshot
  at: number
}
export const loadLastRoom = () => {
  const room = read<LastRoom | null>('room', null)
  return room && Date.now() - room.at < 12 * 3600_000 ? room : null
}
export const saveLastRoom = (room: LastRoom | null) => write('room', room)
