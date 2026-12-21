// Saves the newest all-platform installer zip from GitHub to your Downloads folder. Needs the `gh` CLI.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const repo = 'repos/Aprucka19/GGOverlay'
const gh = (args, options) => execFileSync('gh', ['api', ...args], { maxBuffer: 1024 ** 3, ...options })
const { artifacts } = JSON.parse(gh([`${repo}/actions/artifacts?name=GGOverlay-All-Platforms&per_page=20`]))
const latest = artifacts.find((a) => !a.expired)
if (!latest) throw new Error('No installer bundle yet: check that the latest CI run passed.')
const file = join(homedir(), 'Downloads', 'GGOverlay-All-Platforms.zip')
console.log(`Downloading ${Math.round(latest.size_in_bytes / 1e6)} MB (commit ${latest.workflow_run.head_sha.slice(0, 7)})…`)
writeFileSync(file, gh([`${repo}/actions/artifacts/${latest.id}/zip`]))
console.log(`Saved ${file}`)
