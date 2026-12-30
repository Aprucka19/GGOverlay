// Pretend friends for trying layouts alone: they join your game with a test-pattern camera, show it
// when they owe a drink, and agree to be in your clips.
//
//   npm run fake-friends -- <game code> [how many, default 3]
//
// Build first (`npm run desktop` does). Ctrl+C sends them home.
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const [code, count = '3'] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
/** Only for tests, which run their own relay. */
const relays = process.argv.find((a) => a.startsWith('--relays='))?.slice('--relays='.length)

if (!code || code === 'CODE') {
  console.error('Give the game code shown at the top of your game: npm run fake-friends -- ABCD-EFGH')
  process.exit(1)
}

const NAMES = ['Alex', 'Sam', 'Jordan', 'Riley', 'Casey', 'Morgan', 'Jamie']

const server = await preview({ preview: { port: 4990 }, logLevel: 'silent' })
const site = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  // Windows always has Edge, so nothing extra to download there.
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-background-timer-throttling'],
})

const pages = []
for (const name of NAMES.slice(0, Number(count) || 3)) {
  const context = await browser.newContext({ permissions: ['camera'] })
  const profile = `fake-${name.toLowerCase()}`
  await context.addInitScript((key) => localStorage.getItem(key) ?? localStorage.setItem(key, '{"cameras":"share"}'), `gg.${profile}.settings`)
  const page = await context.newPage()
  await page.goto(`${site}?profile=${profile}${relays ? `&relays=${relays}` : ''}#join=${code.replace(/[\s-]/g, '')}`)
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Join' }).click()
  await page.locator('.set-name').waitFor()
  console.log(`${name} joined`)
  pages.push(page)
}
console.log('Leave this running. Ctrl+C when you are done.')

// The question about clips appears once you are recording.
setInterval(() => {
  for (const page of pages) page.getByRole('button', { name: 'Include my camera' }).click({ timeout: 500 }).catch(() => {})
}, 2000)
