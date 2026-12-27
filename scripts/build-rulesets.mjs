// Validates every file in rulesets/ and rewrites rulesets/index.json, the community library the app reads.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const dir = new URL('../rulesets/', import.meta.url)
const index = []
for (const file of readdirSync(dir).sort()) {
  if (!file.endsWith('.json') || file === 'index.json') continue
  const r = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
  if (r.format !== 'ggoverlay/ruleset' || !r.name || !Array.isArray(r.rules) || !r.rules.length)
    throw new Error(`rulesets/${file} is not a ruleset`)
  index.push({ file, name: r.name, author: r.author ?? '', description: r.description ?? '', rules: r.rules.length, ...(r.game && { game: r.game }) })
}
writeFileSync(new URL('index.json', dir), JSON.stringify(index, null, 2) + '\n')
console.log(`indexed ${index.length} rulesets`)
