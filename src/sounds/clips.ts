import serverSounds from './discord.json'

/** Soundboard clips: the bundled pack plus anything uploaded or received, kept in IndexedDB. */
export interface Clip {
  /** Hash of the audio, so the same sound is one clip everywhere and transfers can be verified. */
  id: string
  name: string
  emoji: string
  mime: string
  /** Base64 audio. */
  data: string
  builtIn?: boolean
}

export const MAX_BYTES = 512 * 1024
export const MAX_SECONDS = 8
export const MAX_BASE64 = Math.ceil(MAX_BYTES / 3) * 4

const text = (v: unknown, max: number, fallback: string) => (typeof v === 'string' && v.trim().slice(0, max)) || fallback

export async function clipId(base64: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64))
  return Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Checks a clip from anywhere (upload, friend, pack) and gives it its real id. */
export async function makeClip(raw: { name?: unknown; emoji?: unknown; mime?: unknown; data?: unknown }): Promise<Clip> {
  const { data, mime } = raw
  if (typeof data !== 'string' || !data || data.length > MAX_BASE64 || !/^[A-Za-z0-9+/]+=*$/.test(data))
    throw new Error(`Clips must be under ${MAX_BYTES / 1024} KB.`)
  if (typeof mime !== 'string' || !/^audio\/[\w.+-]+$/.test(mime)) throw new Error('That is not an audio file.')
  return { id: await clipId(data), name: text(raw.name, 24, 'Sound'), emoji: text(raw.emoji, 8, '🔊'), mime, data }
}

let db: Promise<IDBDatabase> | undefined
function store(mode: IDBTransactionMode) {
  db ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('gg-sounds', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('clips', { keyPath: 'id' })
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  return db.then((d) => d.transaction('clips', mode).objectStore('clips'))
}
const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const changes = new BroadcastChannel('gg-sounds')
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
changes.onmessage = changed
/** Called when clips are added or removed, in this window or another. */
export function onClipsChanged(cb: () => void) {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

// Files dropped in ./pack by scripts/import-discord-sounds.mjs are built into the app.
const files = import.meta.glob<string>('./pack/*.{mp3,ogg,wav,m4a}', { eager: true, query: '?inline', import: 'default' })
const manifests = import.meta.glob<{ default: { file: string; name: string; emoji: string }[] }>('./pack/pack.json', { eager: true })
let pack: Promise<Clip[]> | undefined
const builtIn = () =>
  (pack ??= Promise.all(
    Object.entries(files).map(async ([path, url]) => {
      const file = path.split('/').pop()!
      const meta = Object.values(manifests)[0]?.default.find((m) => m.file === file)
      const [head, data] = url.split(',')
      const mime = head.slice(5).split(';')[0]
      const clip = await makeClip({ name: meta?.name ?? file.replace(/\.\w+$/, ''), emoji: meta?.emoji, mime, data })
      return { ...clip, builtIn: true }
    }),
  ).then(async (clips) => {
    // Keep a copy on this device, so an update built without the pack does not take them away.
    const clipStore = clips.length ? await store('readwrite') : null
    await Promise.all(clips.map((c) => done(clipStore!.put(c))))
    return clips
  }))

const FETCHED = 'gg-discord-sounds'

/**
 * Our Discord server's soundboard. The app holds only the list; each device downloads the audio from
 * Discord once and keeps it. Anything that fails is tried again at the next start.
 */
export async function fetchServerSounds() {
  const have: string[] = JSON.parse(localStorage.getItem(FETCHED) ?? '[]')
  for (const { id, name, emoji } of serverSounds) {
    if (have.includes(id)) continue
    try {
      const response = await fetch(`https://cdn.discordapp.com/soundboard-sounds/${id}`)
      if (!response.ok) continue
      const blob = await response.blob()
      if (blob.size > MAX_BYTES) continue
      const url = await dataUrl(blob)
      const clip = await makeClip({ name, emoji, mime: blob.type, data: url.split(',')[1] })
      await saveClip({ ...clip, builtIn: true })
      have.push(id)
      localStorage.setItem(FETCHED, JSON.stringify(have))
    } catch {
      // Offline, most likely.
    }
  }
}

export async function listClips(): Promise<Clip[]> {
  const [shipped, saved] = await Promise.all([builtIn(), store('readonly').then((s) => done<Clip[]>(s.getAll()))])
  const ids = new Set(shipped.map((c) => c.id))
  return [...shipped, ...saved.filter((c) => !ids.has(c.id))]
}
export const getClip = async (id: string) => (await listClips()).find((c) => c.id === id)

export async function saveClip(clip: Clip) {
  await done((await store('readwrite')).put(clip))
  changes.postMessage(0)
  changed()
}
export async function removeClip(id: string) {
  await done((await store('readwrite')).delete(id))
  changes.postMessage(0)
  changed()
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(blob)
  })

export async function clipFromFile(file: File, name: string, emoji: string): Promise<Clip> {
  if (file.size > MAX_BYTES) throw new Error(`Clips must be under ${MAX_BYTES / 1024} KB.`)
  const url = await dataUrl(file)
  const seconds = await new Promise<number>((resolve, reject) => {
    const audio = new Audio(url)
    audio.onloadedmetadata = () => resolve(audio.duration)
    audio.onerror = () => reject(new Error('That file will not play here. Try an mp3.'))
  })
  if (seconds > MAX_SECONDS) throw new Error(`Clips must be ${MAX_SECONDS} seconds or shorter.`)
  return makeClip({ name, emoji, mime: file.type || 'audio/mpeg', data: url.split(',')[1] })
}

export function playClip(clip: Clip, volume: number) {
  if (volume <= 0) return
  const audio = new Audio(`data:${clip.mime};base64,${clip.data}`)
  audio.volume = Math.min(1, volume)
  void audio.play().catch(() => {})
}
