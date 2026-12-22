// npm run release [patch|minor|major]: bumps the version, tags it and pushes. GitHub does the rest.
import { execFileSync } from 'node:child_process'

const level = process.argv[2] ?? 'patch'
if (!['patch', 'minor', 'major'].includes(level)) throw new Error('Use patch, minor or major.')
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })

if (execFileSync('git', ['status', '--porcelain']).toString().trim()) throw new Error('Commit your changes first.')
run('npm', 'test')
run('npm', 'version', level, '-m', 'Release %s')
run('git', 'push', '--follow-tags')
