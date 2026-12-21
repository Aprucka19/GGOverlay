import type { Ruleset } from './types'
import { sanitizeRuleset } from './rulesets'

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit: number) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) throw new Error('That link is too large to be a ruleset.')
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

/** A whole ruleset packed into a URL fragment, so sharing needs no server. */
export async function encodeRuleset(r: Ruleset): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(r))
  return toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw'), 1e6))
}

export async function decodeRuleset(s: string): Promise<Ruleset> {
  const bytes = await pipe(fromBase64Url(s), new DecompressionStream('deflate-raw'), 200_000)
  return sanitizeRuleset(JSON.parse(new TextDecoder().decode(bytes)))
}
