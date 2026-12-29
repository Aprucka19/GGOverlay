import { RELAY_URL } from './ports'
import { _electron, expect, test } from '@playwright/test'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FAKE_CAMERA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
test.use({ launchOptions: { args: FAKE_CAMERA } })
const temp = () => mkdtempSync(join(tmpdir(), 'gg-'))

test('Winecraft: deaths call themselves, and the team meets on camera and votes', async ({ browser }) => {
  const dir = temp()
  mkdirSync(join(dir, 'logs'))
  const log = join(dir, 'logs', 'latest.log')
  const say = (text: string) => appendFileSync(log, `[13:25:23] [Render thread/INFO]: [System] [CHAT] ${text}\n`)
  writeFileSync(log, '[13:25:23] [Render thread/INFO]: Setting user: Ivy_1\n')

  const app = await _electron.launch({
    args: ['.', ...FAKE_CAMERA, `--user-data-dir=${temp()}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1', GG_MINECRAFT_DIR: dir, GG_DETECT_RUNNING: '1' },
  })
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.evaluate((url) => {
    localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url], cameras: 'share' }))
    localStorage.setItem('gg.detect', JSON.stringify({ game: 'minecraft' }))
  }, RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Ivy')
  await main.getByLabel('Ruleset').selectOption({ label: '⚡ Winecraft (8 rules)' })
  await main.getByRole('button', { name: 'Host game' }).click()
  await expect(main.locator('.connections-strip')).toContainText('Ivy: Connected')
  const code = (await main.locator('.code-chip').innerText()).slice(0, 9).replace('-', '')

  const friend = await (await browser.newContext({ permissions: ['camera'] })).newPage()
  friend.on('pageerror', (e) => errors.push(e.message))
  await friend.addInitScript((url) => localStorage.setItem('gg.friend.settings', JSON.stringify({ relays: [url], cameras: 'share' })), RELAY_URL)
  await friend.goto(`/?profile=friend&relays=${RELAY_URL}#join=${code}`)
  await friend.getByLabel('Your name').fill('Sam')
  await friend.getByRole('button', { name: 'Join' }).click()

  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  overlay.on('pageerror', (e) => errors.push(e.message))
  await expect(overlay.locator('.theme-minecraft .strip-scores li')).toHaveCount(2)
  const shot = async (name: string) => {
    if (!process.env.SHOTS) return
    await overlay.evaluate(() => (document.documentElement.style.background = 'linear-gradient(#79a6ff 45%, #5d8a3a 45%)'))
    await overlay.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
  }

  say('Ivy_1 was fireballed by Ghast')
  say('[Winecraft] Ivy_1 died in the Nether')
  await expect(overlay.locator('.splash .mine')).toContainText('You drink 10 sips')
  await shot('winecraft-death')
  await overlay.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await expect(overlay.locator('.splash')).toHaveCount(0)
  say('Ivy_1 has made the advancement [Stone Age]')
  await expect(friend.locator('.alert')).toContainText('1 sip')
  await friend.locator('.alert').click()

  // The friend is accused from their own phone, with no Minecraft connected.
  await friend.getByRole('button', { name: /Is slacking/ }).click()
  await friend.locator('.player', { hasText: 'Sam' }).click()
  const room = overlay.getByRole('region', { name: 'Team meeting' })
  await expect(room).toContainText('Sam is accused of slacking')
  await expect(friend.getByRole('region', { name: 'Team meeting' })).toContainText('Your fate is in their hands')
  // The accused can neither soften the punishment nor end the meeting.
  await expect(friend.getByRole('button', { name: /5 sips|End meeting/ })).toHaveCount(0)
  // Nothing lies over the meeting, or counts it as a penalty.
  await expect(friend.locator('.toast')).toHaveCount(0)
  await expect(overlay.locator('.splash')).not.toContainText('Team meeting')
  const playing = (name: string) => room.locator(`li[data-player="${name}"] video`).evaluate((v: HTMLVideoElement) => (v.videoWidth ? v.currentTime : 0))
  await expect.poll(() => playing('Ivy'), { timeout: 20_000 }).toBeGreaterThan(0.3)
  await expect.poll(() => playing('Sam'), { timeout: 20_000 }).toBeGreaterThan(0.3)
  // The pictures can be made larger, and are sharper than a drink's. The size stays on screen.
  const width = async () => (await room.locator('li[data-player="Sam"] video').boundingBox())!.width
  const normal = await width()
  await room.getByRole('button', { name: 'Bigger' }).click()
  await expect.poll(width).toBeGreaterThan(normal * 1.3)
  const large = await width()
  await room.getByRole('button', { name: 'Bigger' }).click()
  await expect.poll(width).toBeGreaterThan(large)
  await expect(room.getByRole('button', { name: 'Bigger' })).toBeDisabled()
  const box = (await room.boundingBox())!
  const view = await overlay.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(view.height)
  expect(await room.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  await expect.poll(() => room.locator('li[data-player="Ivy"] video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640)
  await shot('winecraft-meeting-full')
  await room.getByRole('button', { name: 'Smaller' }).click()
  await room.getByRole('button', { name: 'Smaller' }).click()
  await expect.poll(width).toBe(normal)
  for (const more of ['5 sips more', '1 sip more', '1 sip fewer']) await room.getByRole('button', { name: more }).click()
  await expect(room).toContainText('drink 15 sips')
  await shot('winecraft-meeting')
  // Pointing at a button must not hide its label.
  const aye = room.getByRole('button', { name: 'Aye' })
  await aye.hover()
  expect(await aye.evaluate((b) => getComputedStyle(b).color !== getComputedStyle(b).backgroundColor)).toBe(true)
  await aye.click()
  await expect(room).toHaveCount(0)
  await expect(friend.locator('.alert')).toContainText('15 sips')
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await expect(overlay.getByRole('button', { name: /Meeting/ })).toBeVisible()
  await shot('winecraft-open')
  // A break takes a vote, and so does coming back from it.
  await main.getByRole('button', { name: /Pause/ }).click()
  await expect(room).toContainText('stop the clock?')
  await expect(room.getByRole('button', { name: /sips? (more|fewer)/ })).toHaveCount(0)
  await expect(overlay.getByTitle('On a break')).toHaveCount(0)
  await friend.getByRole('region', { name: 'Team meeting' }).getByRole('button', { name: 'Aye' }).click()
  await expect(room).toHaveCount(0)
  await expect(main.getByTitle('On a break')).toBeVisible()
  const stopped = await main.locator('.timer').innerText()
  await main.waitForTimeout(1500)
  expect(await main.locator('.timer').innerText()).toBe(stopped)
  await main.getByRole('button', { name: /Resume clock/ }).click()
  await expect(room).toContainText('start the clock?')
  await friend.getByRole('region', { name: 'Team meeting' }).getByRole('button', { name: 'Aye' }).click()
  await expect(main.getByTitle('On a break')).toHaveCount(0)
  await expect.poll(() => main.locator('.timer').innerText()).not.toBe(stopped)

  expect(errors).toEqual([])
  await app.close()
})
