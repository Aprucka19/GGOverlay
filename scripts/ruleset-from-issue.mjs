// Turns the body of a "Ruleset:" issue into rulesets/<name>.json. The body is untrusted:
// only known fields are copied, with limits, and the file name is derived from a safe slug.
import { existsSync, writeFileSync } from 'node:fs'

function fail(message) {
  console.error(message)
  process.exit(1)
}

const body = process.env.ISSUE_BODY ?? ''
const start = body.indexOf('{')
const end = body.lastIndexOf('}')
if (start < 0 || end < start || end - start > 60_000) fail('no ruleset JSON found in the issue')

let raw
try {
  raw = JSON.parse(body.slice(start, end + 1))
} catch {
  fail('the JSON does not parse')
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const int = (v, max) => Math.min(max, Math.max(1, Math.round(Number(v)) || 1))
const name = text(raw.name, 60)
if (!name) fail('the ruleset needs a name')
if (!Array.isArray(raw.rules) || !raw.rules.length || raw.rules.length > 60) fail('it needs between 1 and 60 rules')

// Game and event ids are only ever looked up, so their shape is all that needs checking.
const slugId = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,24}$/.test(v) ? v : '')
const game = slugId(raw.game)

const ruleset = {
  format: 'ggoverlay/ruleset',
  version: 2,
  name,
  author: text(raw.author, 40),
  description: text(raw.description, 240),
  ...(game && { game }),
  pace: raw.pace ? { minutes: int(raw.pace.minutes, 240), sips: int(raw.pace.sips, 200), ...(raw.pace.glass === true && { glass: true }) } : null,
  rules: raw.rules.map((r, i) => {
    const trigger = text(r?.trigger, 120)
    if (!trigger || !['one', 'all', 'others', 'pace', 'meeting'].includes(r.type)) fail(`rule ${i + 1} is incomplete`)
    const event = game && r.type !== 'pace' ? slugId(r.event) : ''
    return { id: `r${i}`, type: r.type, trigger, message: text(r.message, 200), sips: int(r.sips, 200), ...(event && { event }) }
  }),
}

const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ruleset'
let file = `rulesets/${slug}.json`
for (let n = 2; slug === 'index' || existsSync(file); n++) file = `rulesets/${slug}-${n}.json`
writeFileSync(file, JSON.stringify(ruleset, null, 2) + '\n')
console.log(file)
