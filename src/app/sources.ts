import { sanitizeRuleset } from '../core/rulesets'
import { decodeRuleset } from '../core/share'
import type { Ruleset } from '../core/types'
import { REPO } from './links'

export interface Listing {
  name: string
  author: string
  description: string
  rules: number
  game?: string
  load(): Promise<Ruleset>
}

const bundled = import.meta.glob<{ default: unknown }>('../../rulesets/*.json', { eager: true })
export const builtIn: Ruleset[] = Object.entries(bundled)
  .filter(([path]) => !path.endsWith('index.json'))
  .map(([, mod]) => sanitizeRuleset(mod.default))

export const communityIndex = `https://raw.githubusercontent.com/${REPO}/main/rulesets/index.json`

/** Turns the addresses people actually copy (GitHub pages, gists, repos) into raw file URLs. */
export function rawUrl(input: string): string {
  const url = new URL(input.trim())
  if (url.protocol !== 'https:') throw new Error('Only https links can be imported.')
  const parts = url.pathname.split('/').filter(Boolean)
  if (url.hostname === 'github.com') {
    if (parts.length === 2) return `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/HEAD/rulesets/index.json`
    if (parts[2] === 'blob') return `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${parts.slice(3).join('/')}`
  }
  if (url.hostname === 'gist.github.com' && parts.length === 2) return `https://gist.githubusercontent.com/${parts.join('/')}/raw`
  return url.href
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`Could not download (${res.status}).`)
  const body = await res.text()
  if (body.length > 200_000) throw new Error('That file is too large to be a ruleset.')
  try {
    return JSON.parse(body)
  } catch {
    throw new Error('That link is not a ruleset file.')
  }
}

export async function listSource(indexUrl: string): Promise<Listing[]> {
  const index = await fetchJson(indexUrl)
  if (!Array.isArray(index)) throw new Error('That is not a ruleset library.')
  return index.slice(0, 200).map((entry: any) => ({
    name: String(entry.name),
    author: String(entry.author ?? ''),
    description: String(entry.description ?? ''),
    rules: Number(entry.rules) || 0,
    game: typeof entry.game === 'string' ? entry.game : undefined,
    load: async () => sanitizeRuleset(await fetchJson(new URL(String(entry.file), indexUrl).href)),
  }))
}

/** Chatbots wrap JSON in code fences and chatter; pull out the ruleset itself. */
function findJson(value: string): string | null {
  const fenced = [...value.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((m) => m[1].trim()).filter((b) => /^[{[]/.test(b))
  if (fenced.length) return fenced.at(-1)!
  if (/^[{[]/.test(value)) return value
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  return start >= 0 && end > start && value.includes('"rules"') ? value.slice(start, end + 1) : null
}

function parseRuleset(json: string): Ruleset {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('That ruleset has a formatting mistake. If a chatbot wrote it, ask it to resend it as valid JSON.')
  }
  return sanitizeRuleset(data)
}

/** Accepts a share link, a web address, pasted JSON, or a chatbot reply containing it. */
export async function importText(input: string): Promise<Ruleset> {
  const value = input.trim()
  const json = findJson(value)
  if (json) return parseRuleset(json)
  const shared = value.match(/#r=([A-Za-z0-9_-]+)/)
  if (shared) return decodeRuleset(shared[1])
  if (/^https:\/\//i.test(value)) return sanitizeRuleset(await fetchJson(rawUrl(value)))
  throw new Error('Paste a share link, a web address, or ruleset JSON.')
}
