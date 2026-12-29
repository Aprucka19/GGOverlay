import { _electron, expect, test, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Everything below is done with the mouse alone: no hotkeys and none of the commands they send. */
test('wiggle, drag, resize, settings and undo all work from the overlay', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const errors: string[] = []
  const main = await app.firstWindow()
  main.on('pageerror', (e) => errors.push(e.message))
  await main.getByLabel('Your name').fill('Mo')
  await main.getByRole('button', { name: 'Host game' }).click()
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  overlay.on('pageerror', (e) => errors.push(e.message))
  await expect(overlay.locator('.scores li')).toContainText(['Mo'])

  // The main process only ever asks where the cursor is, so this stands in for the real mouse.
  const cursor = (x: number, y: number) =>
    app.evaluate(({ screen, BrowserWindow }, p) => {
      const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('view=overlay'))!
      const o = w.getContentBounds()
      screen.getCursorScreenPoint = () => ({ x: o.x + p.x, y: o.y + p.y })
    }, { x, y })
  const wiggleOver = async (selector: string) => {
    // The main process learns where the boxes are on the overlay's next tick.
    await overlay.waitForTimeout(1200)
    const b = (await overlay.locator(selector).first().boundingBox())!
    for (let i = 0; i < 8; i++) {
      await cursor(Math.round(b.x + b.width / 2 + (i % 2 ? 50 : -50)), Math.round(b.y + Math.min(40, b.height / 2)))
      await overlay.waitForTimeout(80)
    }
  }
  const drag = async (page: Page, selector: string, dx: number, dy: number) => {
    const b = (await page.locator(selector).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 })
    await page.mouse.up()
  }
  const box = async (selector: string) => (await overlay.locator(selector).boundingBox())!
  const moved = (selector: string, from: { x: number; y: number }) =>
    expect.poll(async () => {
      const b = await box(selector)
      return [Math.round(b.x - from.x), Math.round(b.y - from.y)]
    })

  // Clicks go to the game, except while the soundboard is open: then the next one closes it.
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('view=overlay'))!
    const real = w.setIgnoreMouseEvents.bind(w)
    w.setIgnoreMouseEvents = (ignore, options) => ((globalThis as any).ignoring = ignore, real(ignore, options))
  })
  const ignoring = () => app.evaluate(() => (globalThis as any).ignoring)
  const speaker = (await overlay.getByRole('button', { name: 'Soundboard' }).boundingBox())!
  await overlay.waitForTimeout(1200)
  await cursor(Math.round(speaker.x + speaker.width / 2), Math.round(speaker.y + speaker.height / 2))
  await expect.poll(ignoring).toBe(false)
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await expect(overlay.locator('.panel.side')).toBeVisible()
  await cursor(700, 600)
  await overlay.waitForTimeout(300)
  expect(await ignoring()).toBe(false)
  await overlay.mouse.click(700, 600)
  await expect(overlay.locator('.panel.side')).toHaveCount(0)
  await expect.poll(ignoring).toBe(true)

  // A drink: the cameras can be moved by wiggling over them, without unlocking anything.
  await main.getByRole('button', { name: /Mission Failed/ }).click()
  await expect(overlay.locator('.cams li')).toHaveCount(1)
  await expect(overlay.locator('.cam-handle')).toHaveCount(0)
  await wiggleOver('.cams')
  await expect(overlay.locator('.cam-handle')).toBeVisible()
  await expect(overlay.locator('.hud')).toHaveClass(/hover/)
  let at = await box('.cams')
  await drag(overlay, '.cam-handle', -150, -120)
  await moved('.cams', at).toEqual([-150, -120])
  const width = (await box('.cams .nocam')).width
  await drag(overlay, '.cam-resize', 40, 0)
  await expect.poll(async () => Math.round((await box('.cams .nocam')).width - width)).toBe(40)
  await overlay.locator('.cams').getByRole('button', { name: 'Done' }).click()
  await expect(overlay.locator('.cams')).toHaveCount(0)

  // Arrange, then drag and resize the sample popup.
  await cursor(20, 700)
  await expect(overlay.locator('.panel .rules')).toHaveCount(0, { timeout: 5000 })
  await wiggleOver('.panel')
  await overlay.getByRole('button', { name: /Arrange/ }).click()
  const popup = '.splash .sample'
  // Wait out any announcement still on screen.
  await expect(overlay.locator(popup)).toBeVisible({ timeout: 15_000 })
  at = await box(popup)
  await drag(overlay, popup, -200, 150)
  await moved(popup, at).toEqual([-200, 150])
  const wide = (await box(popup)).width
  await drag(overlay, '.popup-resize', 40, 10)
  await expect.poll(async () => (await box(popup)).width).toBeGreaterThan(wide + 40)

  // Settings live on the overlay too, including reset and undo.
  const settings = overlay.getByRole('dialog', { name: 'GGOverlay settings' })
  await overlay.getByRole('button', { name: '⚙️ Settings' }).click()
  await settings.getByRole('button', { name: '⚙️ Settings' }).click()
  await settings.getByRole('button', { name: 'Accent #4fc3f7' }).click()
  await expect(overlay.locator('.hud')).toHaveAttribute('style', /#4fc3f7/)
  await settings.getByText('Advanced').click()
  const chosen = await box(popup)
  await settings.getByRole('button', { name: 'Reset all sizes and positions' }).click()
  await expect.poll(async () => Math.round((await box(popup)).x)).not.toBe(Math.round(chosen.x))
  await settings.getByRole('button', { name: /Undo last settings change/ }).click()
  await expect.poll(async () => Math.round((await box(popup)).x)).toBe(Math.round(chosen.x))
  // The settings box scrolls, so nothing in it is out of reach.
  expect(await settings.locator('> .body').evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto')
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/overlay-settings.png` })
  await settings.getByRole('button', { name: 'Close settings' }).click()
  await overlay.getByRole('button', { name: 'Lock', exact: true }).click()
  await expect(settings).toHaveCount(0)

  // The main window can unlock it as well.
  await main.getByRole('button', { name: 'Settings' }).click()
  await main.getByRole('button', { name: /Arrange on screen/ }).click()
  await expect(overlay.getByRole('toolbar', { name: 'Arrange overlay' })).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})
