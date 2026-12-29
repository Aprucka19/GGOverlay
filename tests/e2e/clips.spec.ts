import { RELAY_URL } from './ports'
import { _electron, expect, test } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
test.use({ launchOptions: { args: FAKE } })

test('a saved clip is one video, with the camera of a friend who agreed drawn on it', async ({ browser }) => {
  test.setTimeout(150_000)
  const clips = mkdtempSync(join(tmpdir(), 'gg-clips-'))
  const app = await _electron.launch({
    args: ['.', ...FAKE, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1', GG_CLIPS_DIR: clips },
  })
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.evaluate((url) => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url] })), RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Nash')
  await main.getByRole('button', { name: 'Host game' }).click()
  const code = (await main.locator('.code-chip').innerText()).slice(0, 9).replace('-', '')

  const friend = await (await browser.newContext({ permissions: ['camera'] })).newPage()
  friend.on('pageerror', (e) => errors.push(e.message))
  await friend.goto(`/?profile=friend&relays=${RELAY_URL}#join=${code}`)
  await friend.getByLabel('Your name').fill('Fran')
  await friend.getByRole('button', { name: 'Join' }).click()
  await expect(friend.locator('.set-name')).toBeVisible()

  // Recording is off until asked for.
  await expect(main.getByRole('button', { name: /Save clip/ })).toHaveCount(0)
  await main.getByRole('button', { name: 'Settings' }).click()
  await main.getByLabel('Record clips of my games').check()
  await main.getByRole('button', { name: 'Close' }).click()

  // The friend is asked, and agrees with one click.
  await friend.getByRole('button', { name: 'Include my camera' }).click()
  await expect(friend.getByText('Your camera is on for clips')).toBeVisible()
  await main.waitForTimeout(5000)

  await main.getByRole('button', { name: /Save clip/ }).click()
  const files = () => readdirSync(clips).map((f) => join(clips, f))
  await expect.poll(() => files().length, { timeout: 30_000 }).toBe(1)
  expect(basename(files()[0])).toMatch(/^[0-9-]{10} [0-9]{2}[.][0-9]{2}[.][0-9]{2} Nash[.]mp4$/)
  await expect(main.getByText('Clip saved', { exact: true })).toBeVisible()

  // It really plays, and the friend's card is on its left side.
  const data = readFileSync(files()[0]).toString('base64')
  expect(statSync(files()[0]).size).toBeGreaterThan(20_000)
  const found = await friend.evaluate(async (data) => {
    const video = document.createElement('video')
    video.src = `data:video/mp4;base64,${data}`
    await new Promise((ok, no) => ((video.onloadeddata = ok), (video.onerror = () => no(new Error(video.error?.message)))))
    video.currentTime = video.duration / 2
    await new Promise((ok) => (video.onseeked = ok))
    const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight })
    const paint = canvas.getContext('2d')!
    paint.drawImage(video, 0, 0)
    // The dark name bar along the bottom of the one card. The test screen behind it is never dark.
    const w = Math.floor(video.videoWidth * 0.17)
    const x = Math.round(video.videoHeight * 0.02) + Math.round(w / 2)
    const y = Math.round((video.videoHeight + Math.floor(w * 0.75)) / 2) - 4
    const bar = [...paint.getImageData(x, y, 1, 1).data].slice(0, 3)
    return { seconds: video.duration, width: video.videoWidth, bar, picture: canvas.toDataURL('image/png') }
  }, data)
  // The sound came across with it.
  const heard = await friend.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const sound = await new AudioContext().decodeAudioData(bytes.buffer)
    return { seconds: sound.duration, peak: sound.getChannelData(0).reduce((most, v) => Math.max(most, Math.abs(v)), 0) }
  }, data)
  expect(heard.seconds).toBeGreaterThan(2)
  expect(heard.peak).toBeGreaterThan(0.05)
  expect(found.seconds).toBeGreaterThan(2)
  expect(found.seconds).toBeLessThan(35)
  expect(found.width).toBeGreaterThan(300)
  expect(Math.max(...found.bar)).toBeLessThan(90)
  if (process.env.GG_FRAME) writeFileSync(process.env.GG_FRAME, Buffer.from(found.picture.split(',')[1], 'base64'))

  // A folder the player picks, such as a shared drive's, takes the clips from then on. The system's
  // picker cannot be driven, so its answer is given for it.
  const shared = mkdtempSync(join(tmpdir(), 'gg-shared-'))
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, shared)
  await main.getByRole('button', { name: 'Settings' }).click()
  await main.getByRole('button', { name: 'Save clips to…' }).click()
  await expect(main.getByText(shared)).toBeVisible()
  await main.getByRole('button', { name: 'Close' }).click()
  await main.waitForTimeout(5500)
  await main.getByRole('button', { name: /Save clip/ }).click()
  await expect.poll(() => readdirSync(shared).length, { timeout: 30_000 }).toBe(1)
  expect(readdirSync(shared)[0]).toContain(' Nash.mp4')
  expect(files()).toHaveLength(1)

  // If that folder is gone, say a drive that is not running, the clip still lands somewhere.
  rmSync(shared, { recursive: true })
  await main.waitForTimeout(5500)
  await main.getByRole('button', { name: /Save clip/ }).click()
  await expect.poll(() => files().length, { timeout: 30_000 }).toBe(2)
  await expect(main.getByText(/clips folder is not there/)).toBeVisible()
  expect(existsSync(shared)).toBe(false)

  // The overlay has its own button, which asks the main window to save. Saves are at least 5 s apart.
  await main.waitForTimeout(5500)
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await overlay.getByRole('button', { name: 'Save clip' }).first().click()
  await expect.poll(() => files().length, { timeout: 30_000 }).toBe(3)
  expect(errors).toEqual([])
  await app.close()
})
