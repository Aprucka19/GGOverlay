import { RELAY_URL } from './ports'
import { _electron, expect, test, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FAKE_CAMERA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
test.use({ launchOptions: { args: FAKE_CAMERA } })

const launch = () =>
  _electron.launch({
    args: ['.', ...FAKE_CAMERA, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })

async function setCameras(page: Page, mode: string) {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel('Drink cameras').selectOption(mode)
  await page.getByRole('button', { name: 'Close' }).click()
}

test('the overlay carries the video, and a phone or friend sees it', async ({ browser }) => {
  const app = await launch()
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.evaluate((url) => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url] })), RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Desk')
  await main.getByRole('button', { name: 'Host game' }).click()
  await setCameras(main, 'share')
  const code = (await main.locator('.code-chip').innerText()).slice(0, 9).replace('-', '')

  const friend = await (await browser.newContext({ permissions: ['camera'] })).newPage()
  friend.on('pageerror', (e) => errors.push(e.message))
  await friend.goto(`/?profile=friend&relays=${RELAY_URL}#join=${code}`)
  await friend.getByLabel('Your name').fill('Fran')
  await friend.getByRole('button', { name: 'Join' }).click()
  await setCameras(friend, 'share')

  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  overlay.on('pageerror', (e) => errors.push(e.message))
  await expect(overlay.locator('.scores li')).toHaveCount(2)

  await friend.getByRole('button', { name: /Mission Failed/ }).click()
  await friend.locator('.alert').click()
  const playing = (page: typeof friend, name: string) =>
    page.locator(`.cams li[data-player="${name}"] video`).evaluate((v: HTMLVideoElement) => (v.videoWidth ? v.currentTime : 0))
  await expect.poll(() => playing(overlay, 'Fran'), { timeout: 20_000 }).toBeGreaterThan(0.5)
  await expect.poll(() => playing(overlay, 'Desk'), { timeout: 20_000 }).toBeGreaterThan(0.5)
  await expect.poll(() => playing(friend, 'Desk'), { timeout: 20_000 }).toBeGreaterThan(0.5)
  // Opening the soundboard leaves the camera links alone: the very same video stays on screen.
  const video = overlay.locator('.cams li[data-player="Fran"] video')
  await video.evaluate((v) => Object.assign(v, { kept: true }))
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await expect(overlay.locator('.panel.side')).toBeVisible()
  await overlay.waitForTimeout(500)
  expect(await video.evaluate((v: any) => v.kept)).toBe(true)
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  // The main window hands the video to the overlay.
  await expect(main.locator('.cams video')).toHaveCount(0)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/overlay-cams.png`, omitBackground: true })

  // Hiding the overlay stops my camera; showing it brings it back.
  const shown = (visible: boolean) =>
    app.evaluate(({ BrowserWindow }, v) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('view=overlay'))!
      w.webContents.send('overlay:shown', v)
    }, visible)
  await shown(false)
  await expect(friend.locator('.cams li[data-player="Desk"] video')).toHaveCount(0)
  await shown(true)
  await expect.poll(() => playing(friend, 'Desk'), { timeout: 20_000 }).toBeGreaterThan(0.5)

  // The Done hotkey reaches the main window, which tells the room.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((b) => !b.webContents.getURL().includes('view=overlay'))!.webContents.send('drink:done')
  })
  await expect(friend.locator('.cams li[data-player="Desk"]')).toContainText('✓ done')
  await friend.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await expect(overlay.locator('.cams')).toHaveCount(0)
  expect(errors).toEqual([])
  await app.close()
})

test('the Spotify panel shows the track and sends its controls', async () => {
  test.skip(process.platform !== 'darwin', 'Spotify control is macOS only for now')
  const app = await launch()
  const main = await app.firstWindow()
  await expect(main.getByLabel('Your name')).toBeVisible()
  // Stand in for Spotify, so the test never touches whatever is really playing.
  await app.evaluate(({ ipcMain }) => {
    const sent: unknown[] = []
    Object.assign(globalThis, { sent })
    const now = { status: 'paused', title: 'Test Song', artist: 'The Testers', album: 'Fixtures', durationMs: 200_000, positionMs: 60_000, volume: 40, art: '' }
    ipcMain.removeHandler('spotify:read')
    ipcMain.removeHandler('spotify:command')
    ipcMain.handle('spotify:read', () => now)
    ipcMain.handle('spotify:command', (_e, name, value) => (sent.push([name, value]), now))
  })
  await main.getByLabel('Your name').fill('Dee')
  await main.getByRole('button', { name: 'Host game' }).click()
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await expect(overlay.locator('.scores li')).toContainText(['Dee'])
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await overlay.getByRole('button', { name: 'Spotify' }).click()
  const side = overlay.locator('.panel.side')
  await expect(side).toContainText('Test Song')
  await expect(side).toContainText('The Testers')
  await expect(side).toContainText('1:00')
  for (const name of ['Play', 'Next track', 'Previous track', 'Forward 15 seconds', 'Back 15 seconds']) await side.getByRole('button', { name }).click()
  await side.locator('input[type=range]').fill('25')
  await expect.poll(() => app.evaluate(() => (globalThis as any).sent)).toEqual([
    ['playpause', undefined],
    ['next', undefined],
    ['previous', undefined],
    ['seek', 75_000],
    ['seek', 45_000],
    ['volume', 25],
  ])
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/overlay-spotify.png`, omitBackground: true })
  // The soundboard takes the same spot.
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await expect(side).not.toContainText('Test Song')
  await app.close()
})

test('a blocked camera offers the settings page that fixes it', async () => {
  test.skip(process.platform !== 'darwin', 'stands in for the macOS refusal')
  const app = await launch()
  const main = await app.firstWindow()
  await expect(main.getByLabel('Your name')).toBeVisible()
  // Refuse the camera, and catch what would have been opened.
  await app.evaluate(({ ipcMain, shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    ipcMain.removeHandler('camera:access')
    ipcMain.handle('camera:access', () => false)
    shell.openExternal = async (url: string) => void opened.push(url)
  })
  await main.getByLabel('Your name').fill('Bea')
  await main.getByRole('button', { name: 'Host game' }).click()
  await main.getByRole('button', { name: 'Settings' }).click()
  await main.getByLabel('Drink cameras').selectOption('share')
  await expect(main.getByText('Camera blocked')).toBeVisible()
  await main.getByRole('button', { name: 'Open camera settings' }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as any).opened)).toEqual(['x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'])
  await app.close()
})

test('cameras start off, and my own tile offers to turn mine on', async () => {
  const app = await launch()
  const main = await app.firstWindow()
  await main.evaluate((url) => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url] })), RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Ivy')
  await main.getByLabel('Ruleset').selectOption({ label: '⚡ Winecraft (8 rules)' })
  await main.getByRole('button', { name: 'Host game' }).click()
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await main.getByRole('button', { name: /A toast/ }).click()
  const tile = overlay.locator('.cams li[data-player="Ivy"]')
  const offer = tile.getByRole('button', { name: /Show my camera/ })
  await expect(offer).toBeVisible()
  // It must not lie under Done, down to the tile of a 1024 pixel wide screen. The width follows the display.
  const done = tile.getByRole('button', { name: 'Done' })
  for (const width of [121, 151, 161, 181, 227, 243]) {
    await overlay.addStyleTag({ content: `.cams.column { width: ${width}px !important; --tile: ${Math.round(width / 1.4)}px !important; }` })
    const [a, b, box] = [(await offer.boundingBox())!, (await done.boundingBox())!, (await tile.boundingBox())!]
    expect(Math.round(box.width)).toBe(width)
    expect(a.y + a.height <= b.y || a.x + a.width <= b.x, `clear of Done at ${width}`).toBe(true)
    expect(a.x).toBeGreaterThanOrEqual(box.x)
    if (process.env.SHOTS) await tile.screenshot({ path: `${process.env.SHOTS}/tile-${width}.png` })
  }
  await offer.click()
  await expect.poll(() => tile.locator('video').evaluate((v: HTMLVideoElement) => (v.videoWidth ? v.currentTime : 0)), { timeout: 15_000 }).toBeGreaterThan(0.3)
  await expect(offer).toHaveCount(0)
  await app.close()
})

test('the camera can be picked from the overlay, and a missing one is not swapped for another', async () => {
  const app = await launch()
  const main = await app.firstWindow()
  await main.getByLabel('Your name').fill('Obi')
  await main.getByRole('button', { name: 'Host game' }).click()
  await setCameras(main, 'share')
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await expect(overlay.locator('.scores li')).toContainText(['Obi'])
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await overlay.getByRole('button', { name: /Settings/ }).click()
  const picker = overlay.getByRole('dialog').getByLabel('Camera', { exact: true })
  await expect.poll(() => picker.locator('option').count()).toBeGreaterThan(1)
  const id = (await picker.locator('option').nth(1).getAttribute('value'))!
  await picker.selectOption(id)
  await expect(picker).toHaveValue(id)
  const saved = () => main.evaluate(() => JSON.parse(localStorage.getItem('gg.me.settings')!).cameraId)
  await expect.poll(saved).toBe(id)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/camera-picker.png`, omitBackground: true })

  // A camera that has gone away stays chosen, and says so.
  await main.evaluate(() => localStorage.setItem('gg.me.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('gg.me.settings')!), cameraId: 'unplugged' })))
  await main.reload()
  await main.getByRole('button', { name: 'Host game' }).click()
  await main.getByRole('button', { name: 'Settings' }).click()
  await expect(main.getByLabel('Camera', { exact: true })).toHaveValue('unplugged')
  await main.getByLabel('Drink cameras').selectOption('share')
  await main.getByLabel('Drink cameras').selectOption('watch')
  await main.getByLabel('Drink cameras').selectOption('share')
  await expect(main.getByText('That camera was not found')).toBeVisible()
  await app.close()
})
