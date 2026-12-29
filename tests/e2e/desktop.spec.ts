import { RELAY_URL } from './ports'
import { _electron, expect, test } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('desktop app hosts a game and drives the overlay', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.getByLabel('Your name').fill('Desk')
  await main.getByRole('button', { name: 'Host game' }).click()

  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  overlay.on('pageerror', (e) => errors.push(e.message))
  await expect(overlay.locator('.scores li')).toContainText(['Desk'])

  // The panel sits in the top-right corner by default.
  const panel = (await overlay.locator('.panel').boundingBox())!
  const width = await overlay.evaluate(() => innerWidth)
  expect(Math.round(width - panel.x - panel.width)).toBe(16)

  // The same commands the global hotkeys send.
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('view=overlay'))!
    w.webContents.send('overlay:command', 'palette')
  })
  await expect(overlay.getByText('What happened?')).toBeVisible()
  await overlay.keyboard.press('6') // Broforce: "Mission Failed"
  await expect(overlay.locator('.scores b')).toHaveText('0.3')
  await expect(overlay.locator('.splash')).toContainText('5 sips')
  await expect(main.locator('.player small').last()).toContainText('5 sips')

  if (process.env.SHOTS) {
    await overlay.screenshot({ path: `${process.env.SHOTS}/overlay.png`, omitBackground: true })
    await main.screenshot({ path: `${process.env.SHOTS}/desktop.png` })
  }
  expect(errors).toEqual([])
  await app.close()
})

test('wiggling the mouse wakes the overlay, and moving away puts it to sleep', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const main = await app.firstWindow()
  await main.getByLabel('Your name').fill('Wig')
  await main.getByRole('button', { name: 'Host game' }).click()
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await expect(overlay.locator('.scores li')).toContainText(['Wig'])
  await expect(overlay.locator('.panel .rules')).toHaveCount(0)
  const box = (await overlay.locator('.panel').boundingBox())!

  // Stand in for the real mouse: the main process only ever asks where the cursor is.
  const moveCursor = (x: number, y: number) =>
    app.evaluate(({ screen, BrowserWindow }, p) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('view=overlay'))!
      const o = w.getContentBounds()
      screen.getCursorScreenPoint = () => ({ x: o.x + p.x, y: o.y + p.y })
    }, { x, y })
  const middle = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 40) }
  for (let i = 0; i < 8; i++) {
    await moveCursor(middle.x + (i % 2 ? 60 : -60), middle.y)
    await overlay.waitForTimeout(80)
  }

  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await expect(overlay.locator('.panel.side')).toBeVisible()
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await overlay.getByRole('button', { name: /Mission Failed/ }).click()
  await expect(overlay.locator('.recent')).toContainText('Mission failed')
  await overlay.locator('.recent').getByRole('button', { name: 'Undo' }).click()
  await expect(overlay.locator('.recent li').last()).toHaveClass(/undone/)

  await moveCursor(20, 600)
  await expect(overlay.locator('.panel .rules')).toHaveCount(0, { timeout: 5000 })
  await app.close()
})

test('the overlay closes with the game or from itself, and Quit exits', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const main = await app.firstWindow()
  await main.getByLabel('Your name').fill('Quinn')
  await main.getByRole('button', { name: 'Host game' }).click()
  const openOverlay = async () => {
    const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
    await expect(overlay.locator('.scores li')).toContainText(['Quinn'])
    return overlay
  }

  // Hidden from the overlay's own button: the main window notices.
  const first = await openOverlay()
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  // Move it by the handle and stretch it by the corner.
  const panel = first.locator('.panel').first()
  const dragBy = async (selector: string, dx: number, dy: number) => {
    const b = (await first.locator(selector).boundingBox())!
    await first.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await first.mouse.down()
    await first.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 })
    await first.mouse.up()
    // The new place is saved by the main window and sent back; no hand drags again that fast.
    await first.waitForTimeout(250)
  }
  // However low it is put, the panel stays on screen so the corner can be reached.
  const screenHeight = await first.evaluate(() => innerHeight)
  await dragBy('.handle', 0, screenHeight / 2)
  await expect.poll(async () => {
    const corner = (await first.locator('.resize').boundingBox())!
    return corner.y + corner.height <= screenHeight
  }).toBe(true)
  await dragBy('.handle', 0, -screenHeight)
  // Dragged hard left, the panel stays on screen and the soundboard opens to its right.
  const screenWidth = await first.evaluate(() => innerWidth)
  await dragBy('.handle', -screenWidth, 0)
  await expect.poll(async () => Math.round((await panel.boundingBox())!.x)).toBe(0)
  await first.getByRole('button', { name: 'Soundboard' }).click()
  const side = (await first.locator('.panel.side').boundingBox())!
  const main0 = (await panel.boundingBox())!
  expect(side.x).toBeGreaterThanOrEqual(main0.x + main0.width)
  expect(side.x + side.width).toBeLessThanOrEqual(screenWidth)
  await first.getByRole('button', { name: 'Soundboard' }).click()
  await dragBy('.handle', screenWidth, 0)
  const before = (await panel.boundingBox())!
  await dragBy('.handle', -200, 100)
  await expect.poll(async () => Math.round((await panel.boundingBox())!.x - before.x)).toBe(-200)
  await dragBy('.resize', -120, 60)
  await expect.poll(async () => Math.round((await panel.boundingBox())!.width - before.width)).toBe(120)
  if (process.env.SHOTS) await first.screenshot({ path: `${process.env.SHOTS}/resized.png` })

  await Promise.all([first.waitForEvent('close'), first.getByRole('button', { name: 'Hide overlay' }).click()])

  // Leaving the game takes the overlay with it.
  const second = await openOverlay()
  await main.getByRole('button', { name: 'Leave' }).click()
  await Promise.all([second.waitForEvent('close'), main.getByRole('button', { name: 'Step away' }).click()])
  expect(app.windows()).toHaveLength(1)

  await Promise.all([app.waitForEvent('close'), main.getByRole('button', { name: 'Quit GGOverlay' }).click()])
})

test('Slay the Spire gets a wide strip up top that opens out, and pieces can be arranged', async () => {
  const app = await _electron.launch({ args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`], env: { ...process.env, GG_ALLOW_MULTIPLE: '1' } })
  const main = await app.firstWindow()
  await main.evaluate((url) => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: [url] })), RELAY_URL)
  await main.reload()
  await main.getByLabel('Your name').fill('Ivy')
  await main.getByLabel('Ruleset').selectOption({ label: '⚡ Slay the Spire 2 (11 rules)' })
  await main.getByRole('button', { name: 'Host game' }).click()
  const opened = app.waitForEvent('window')
  await main.getByRole('button', { name: /Overlay off/ }).click()
  const overlay = await opened
  const strip = overlay.locator('.panel.strip')
  await expect(strip).toContainText('Ivy')
  const rest = (await strip.boundingBox())!
  expect(rest.width).toBeGreaterThan(rest.height * 6)
  expect(rest.y).toBeLessThan(60)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/strip.png` })
  // Sounds open straight from the resting strip, without waking the overlay.
  await strip.getByRole('button', { name: 'Soundboard' }).click()
  await expect(overlay.locator('.panel.side')).toBeVisible()
  await expect(strip).toBeVisible()
  await strip.getByRole('button', { name: 'Soundboard' }).click()
  await expect(overlay.locator('.panel.side')).toHaveCount(0)

  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await expect(overlay.getByRole('button', { name: /Finish drink/ })).toBeVisible()
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/opened.png` })
  await overlay.getByRole('button', { name: /Uses a potion/ }).click()
  await overlay.locator('.player').click()
  await expect(overlay.locator('.splash strong')).toBeVisible()
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/notice.png` })
  // A second penalty stacks. Both are answered under my camera, never here. Undo is in the panel, not here.
  await overlay.getByRole('button', { name: /Gets a curse/ }).click()
  await overlay.locator('.player').click()
  const cards = overlay.locator('.splash .stack li')
  await expect(cards).toHaveCount(2)
  await expect(overlay.locator('.splash .tally')).toContainText('You owe 4 sips')
  await expect(overlay.locator('.splash').getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await expect(overlay.locator('.splash').getByRole('button', { name: /Done|Wait/ })).toHaveCount(0)
  const mine = overlay.locator('.cams li')
  const picture = (await mine.locator('.nocam').boundingBox())!
  for (const name of ['Done', 'Wait']) expect((await mine.getByRole('button', { name }).boundingBox())!.y).toBeGreaterThanOrEqual(picture.y + picture.height)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/stack.png` })
  await mine.getByRole('button', { name: 'Wait' }).click()
  // Both are put off, so neither the notices nor the camera stay.
  await expect(overlay.locator('.splash')).toHaveCount(0)
  await expect(overlay.locator('.cams')).toHaveCount(0)
  // What is waiting sits up by the overlay itself, not in the middle of the game.
  await overlay.locator('.panel.topbar').getByRole('button', { name: '4 sips waiting' }).click()
  await overlay.locator('.panel.side .waiting').getByRole('button', { name: 'Resume' }).first().click()
  await expect(mine.getByRole('button', { name: 'Done' })).toBeVisible()
  await expect(overlay.locator('.panel.side')).toHaveCount(0)
  await expect(overlay.locator('.later-count:visible')).toHaveCount(1)
  await expect(overlay.locator('.recent').getByRole('button', { name: 'Undo' }).first()).toBeVisible()
  // Drink videos are a column down the left edge, clear of the opened panel.
  const videoBox = (await overlay.locator('.cams.column').boundingBox())!
  const panelBox = (await overlay.locator('.panel.topbar').boundingBox())!
  expect(videoBox.x).toBeLessThan(40)
  expect(videoBox.x + videoBox.width).toBeLessThan(panelBox.x)
  // Quick rules leave the header's buttons their own size.
  const command = (cmd: string) =>
    app.evaluate(({ BrowserWindow }, c) => {
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', c)
    }, cmd)
  await command('palette')
  await expect(overlay.getByText('What happened?')).toBeVisible()
  expect((await overlay.getByRole('button', { name: 'Soundboard' }).boundingBox())!.width).toBeLessThan(90)
  await command('interactive')

  await overlay.getByRole('button', { name: /Settings & connections/ }).click()
  const dialog = overlay.getByRole('dialog', { name: 'GGOverlay settings' })
  await dialog.getByRole('button', { name: '⚙️ Settings' }).click()
  await dialog.getByRole('button', { name: /Arrange on screen/ }).click()
  const videos = overlay.locator('.cams')
  const before = (await videos.boundingBox())!
  await overlay.mouse.move(before.x + 30, before.y + 30)
  await overlay.mouse.down()
  await overlay.mouse.move(before.x + 180, before.y + 130, { steps: 5 })
  await overlay.mouse.up()
  const after = (await videos.boundingBox())!
  expect(Math.round(after.x - before.x)).toBeCloseTo(150, -1)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/arrange.png` })
  const saved = await overlay.evaluate(() => JSON.parse(localStorage.getItem('gg.me.settings')!).layouts.sts2.videos)
  expect(saved.x).toBeGreaterThan(0.1)
  expect(saved.x).toBeLessThan(0.5)

  // The strip itself moves and widens the same way, and the toolbar takes the last change back.
  const drag = async (selector: string, dx: number, dy: number) => {
    const b = (await overlay.locator(selector).boundingBox())!
    await overlay.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await overlay.mouse.down()
    await overlay.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 })
    await overlay.mouse.up()
  }
  const was = (await strip.boundingBox())!
  await drag('.panel.strip .handle', -100, 40)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.x - was.x)).toBe(-100)
  await drag('.panel.strip .resize', 30, 0)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.width - was.width)).toBe(60)
  const toolbar = overlay.getByRole('toolbar')
  await toolbar.getByRole('button', { name: /Undo/ }).click()
  await expect.poll(async () => Math.round((await strip.boundingBox())!.width - was.width)).toBe(0)
  await toolbar.getByRole('button', { name: 'Done' }).click()
  await expect(toolbar).toHaveCount(0)
  await app.close()
})

test('the desktop app opens only Spotify Jam links', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const main = await app.firstWindow()
  // Record instead of opening a browser, and leave the real clipboard alone.
  await app.evaluate(({ shell, clipboard }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened, copied: '' })
    shell.openExternal = async (url) => void opened.push(url)
    clipboard.readText = async () => (globalThis as any).copied
  })
  const copy = (text: string) => app.evaluate((_e, t) => void Object.assign(globalThis, { copied: t }), text)

  await copy('my password')
  expect(await main.evaluate(() => (window as any).ggDesktop.jamFromClipboard())).toBeNull()
  expect(await main.evaluate(() => (window as any).ggDesktop.openJam('https://evil.example/x'))).toBe(false)

  await main.getByLabel('Your name').fill('Desk')
  await main.getByRole('button', { name: 'Host game' }).click()
  await main.getByRole('button', { name: '🎵 Jam' }).click()
  await main.getByRole('button', { name: 'Share the Jam link I copied' }).click()
  await expect(main.getByText('The last thing you copied has no Jam link in it')).toBeVisible()
  await copy('Join my Jam on Spotify https://spotify.link/jH1zNjsQf9b\n')
  await main.getByRole('button', { name: 'Share the Jam link I copied' }).click()
  await main.getByRole('button', { name: 'Close' }).click()
  await main.getByRole('button', { name: 'Join Jam' }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as any).opened)).toEqual(['https://spotify.link/jH1zNjsQf9b'])
  await app.close()
})
