import { RELAY_URL } from './ports'
import { _electron, expect, test } from '@playwright/test'
import { mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A Mac records through the system's capture request instead of naming a screen. This drives that
// route with the app's own window standing in for the screen. What macOS itself allows and hands
// over can only be tried on a Mac.
test("a clip recorded through the system's capture request is saved", async () => {
  const clips = mkdtempSync(join(tmpdir(), 'gg-clips-'))
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1', GG_CLIPS_DIR: clips, GG_CLIPS_VIA_DISPLAY: '1' },
  })
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.evaluate((url) => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url] })), RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Nash')
  await main.getByRole('button', { name: 'Host game' }).click()
  await main.getByRole('button', { name: 'Settings' }).click()
  await main.getByLabel('Record clips of my games').check()
  await main.getByRole('button', { name: 'Close' }).click()
  await main.waitForTimeout(4000)

  await main.getByRole('button', { name: /Save clip/ }).click()
  await expect.poll(() => readdirSync(clips).length, { timeout: 30_000 }).toBe(1)
  expect(statSync(join(clips, readdirSync(clips)[0])).size).toBeGreaterThan(10_000)
  expect(errors).toEqual([])
  await app.close()
})
