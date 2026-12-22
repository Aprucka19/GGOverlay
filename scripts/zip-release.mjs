// Zips the installers built in release/ (sound pack included) into your Downloads folder.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

copyFileSync('scripts/HOW-TO-INSTALL.txt', 'release/HOW-TO-INSTALL.txt')
const files = readdirSync('release').filter((f) => /\.(dmg|exe|AppImage)$|^HOW-TO/.test(f))
const out = join(homedir(), 'Downloads', 'GGOverlay-All-Platforms.zip')
rmSync(out, { force: true })
execFileSync('zip', ['-j', '-q', out, ...files.map((f) => join('release', f))])
console.log(`Saved ${out}`)
