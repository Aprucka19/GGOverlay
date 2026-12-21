import { fromBase64Url, toBase64Url } from '../core/share'

// No 0/O, 1/I/L: codes get read out loud over voice chat.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 8

export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

export const normalizeCode = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, '')
export const prettyCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`

export interface RoomKeys {
  /** Public address of the room on the relays; reveals nothing about the code. */
  topic: string
  seal(value: unknown): Promise<string>
  open(data: string): Promise<unknown>
}

export async function deriveRoom(code: string): Promise<RoomKeys> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits'])
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ggoverlay/v2'), iterations: 100_000 },
      base,
      512,
    ),
  )
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    topic: toBase64Url(bits.slice(32)),
    async seal(value) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)))
      const out = new Uint8Array(12 + data.byteLength)
      out.set(iv)
      out.set(new Uint8Array(data), 12)
      return toBase64Url(out)
    },
    async open(data) {
      const bytes = fromBase64Url(data)
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))
      return JSON.parse(new TextDecoder().decode(plain))
    },
  }
}
