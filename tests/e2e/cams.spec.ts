import { RELAY_URL } from './ports'
import { expect, test, type Page } from '@playwright/test'

// Chromium's built-in moving test pattern stands in for a webcam.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

const errors: string[] = []

async function setCameras(page: Page, mode: string) {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel('Drink cameras').selectOption(mode)
  await page.getByRole('button', { name: 'Close' }).click()
}

async function player(page: Page, name: string, mode: string, code = '') {
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()))
  // Keep hold of the connections so the test can see what is really being sent.
  await page.addInitScript(() => {
    const Native = RTCPeerConnection
    const all: RTCPeerConnection[] = []
    Object.assign(window, { pcs: all })
    window.RTCPeerConnection = class extends Native {
      constructor(config?: RTCConfiguration) {
        super(config)
        all.push(this)
      }
    }
  })
  await page.goto(`/?profile=${name}&relays=${RELAY_URL}${code && `#join=${code}`}`)
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: code ? 'Join' : 'Host game' }).click()
  await setCameras(page, mode)
}

/** How many open links have a camera attached, and the video bytes sent so far. */
const sending = (page: Page) =>
  page.evaluate(async () => {
    let tracks = 0
    let bytes = 0
    for (const pc of (window as any).pcs as RTCPeerConnection[]) {
      if (pc.connectionState === 'closed') continue
      tracks += pc.getSenders().filter((s) => s.track?.readyState === 'live').length
      for (const r of (await pc.getStats()).values()) if (r.type === 'outbound-rtp') bytes += r.bytesSent
    }
    return { tracks, bytes }
  })
const playing = (page: Page, name: string) =>
  page.locator(`.cams li[data-player="${name}"] video`).evaluate((v: HTMLVideoElement) => (v.videoWidth ? v.currentTime : 0))

test('cameras go up while someone owes a drink and stop at Done', async ({ browser }) => {
  const host = await (await browser.newContext({ permissions: ['camera'] })).newPage()
  const guest = await (await browser.newContext({ permissions: ['camera'] })).newPage()
  const watcher = await (await browser.newContext()).newPage()
  await player(host, 'Hanna', 'share')
  const code = (await host.locator('.code-chip').innerText()).slice(0, 9).replace('-', '')
  await player(guest, 'Gus', 'share', code)
  await player(watcher, 'Wes', 'watch', code)
  await expect(host.locator('.player')).toHaveCount(3)

  // Connected, but nothing is sent while nobody is drinking.
  await expect.poll(() => host.evaluate(() => (window as any).pcs.filter((p: RTCPeerConnection) => p.connectionState === 'connected').length), { timeout: 20_000 }).toBe(2)
  expect(await sending(host)).toEqual({ tracks: 0, bytes: 0 })
  await expect(host.locator('.cams')).toHaveCount(0)

  // Everyone drinks: all three tiles appear everywhere, with video from the two who share.
  await host.getByRole('button', { name: /Mission Failed/ }).click()
  for (const page of [host, guest, watcher]) {
    await page.locator('.alert').click()
    await expect(page.locator('.cams li')).toHaveCount(3)
  }
  for (const [page, name] of [[watcher, 'Hanna'], [watcher, 'Gus'], [host, 'Gus'], [guest, 'Hanna'], [host, 'Hanna']] as const)
    await expect.poll(() => playing(page, name), { timeout: 20_000 }).toBeGreaterThan(0.5)
  await expect.poll(async () => (await sending(host)).tracks).toBe(2)
  await expect(watcher.locator('.cams li[data-player="Wes"] video')).toHaveCount(0)
  await expect(host.locator('.cams li[data-player="Wes"]')).toContainText('Only watching')
  if (process.env.SHOTS) await host.screenshot({ path: `${process.env.SHOTS}/cams.png`, fullPage: true })

  // The strip cannot be hidden while it holds a Done button you still owe.
  await expect(watcher.locator('.cams').getByRole('button', { name: 'Hide' })).toHaveCount(0)

  // Done is in reach without scrolling, on a phone-sized screen too.
  await host.setViewportSize({ width: 375, height: 640 })
  for (const name of ['Done', 'Wait']) await expect(host.locator('.cams').getByRole('button', { name })).toBeInViewport({ ratio: 1 })

  // Done by one does not take any camera down.
  await host.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await expect(watcher.locator('.cams li[data-player="Hanna"]')).toContainText('✓ done')
  await expect(watcher.locator('.cams li')).toHaveCount(3)
  expect((await sending(host)).tracks).toBe(2)

  await guest.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await watcher.locator('.cams').getByRole('button', { name: 'Done' }).click()
  for (const page of [host, guest, watcher]) await expect(page.locator('.cams')).toHaveCount(0)
  await expect.poll(async () => (await sending(host)).tracks).toBe(0)
  const { bytes } = await sending(host)
  await host.waitForTimeout(1500)
  expect((await sending(host)).bytes).toBe(bytes)

  // One drinker: only their camera.
  await watcher.getByRole('button', { name: /Someone is killed/ }).click()
  await watcher.locator('.player', { hasText: 'Gus' }).click()
  await expect(host.locator('.cams li')).toHaveCount(1)
  await expect.poll(() => playing(host, 'Gus'), { timeout: 20_000 }).toBeGreaterThan(0.5)
  expect((await sending(host)).tracks).toBe(0)

  // Turning cameras off mid-drink hangs up.
  await guest.locator('.alert').click()
  await setCameras(guest, 'off')
  await expect(host.locator('.cams li video')).toHaveCount(0)
  await expect(host.locator('.cams li')).toContainText('Gus')
  await expect(host.locator('.cams li')).toContainText('Cameras off')

  // Someone whose cameras are still off is offered the picture, right where it is missing.
  await guest.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await setCameras(watcher, 'off')
  await watcher.getByRole('button', { name: /Someone is killed/ }).click()
  await watcher.locator('.player', { hasText: 'Hanna' }).click()
  await watcher.locator('.cams').getByRole('button', { name: 'Turn on video' }).click()
  await expect.poll(() => playing(watcher, 'Hanna'), { timeout: 20_000 }).toBeGreaterThan(0.5)
  expect(errors).toEqual([])
})
