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
