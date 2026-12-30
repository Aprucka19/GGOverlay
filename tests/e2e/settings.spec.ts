import { RELAY_URL } from './ports'
import { _electron, expect, test } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('settings on a phone: saved, shared rules from the host only, and resettable', async ({ browser }) => {
  const host = await (await browser.newContext({ viewport: { width: 375, height: 700 } })).newPage()
  const guest = await (await browser.newContext()).newPage()
  await host.goto(`/?profile=h&relays=${RELAY_URL}`)
  await host.getByLabel('Your name').fill('Hana')
  await host.getByRole('button', { name: 'Host game' }).click()
  const code = (await host.locator('.code-chip').innerText()).slice(0, 9).replace('-', '')
  await guest.goto(`/?profile=g&relays=${RELAY_URL}#join=${code}`)
  await guest.getByLabel('Your name').fill('Gil')
  await guest.getByRole('button', { name: 'Join' }).click()
  await expect(guest.locator('.player')).toHaveCount(2)

  await host.getByRole('button', { name: 'Settings' }).click()
  await host.getByLabel(/^Video size/).fill('220')
  await host.getByLabel(/^Stay on screen/).fill('4')
  await host.getByLabel('Wait for Done').selectOption('300')
  await guest.getByRole('button', { name: 'Settings' }).click()
  await expect(guest.getByLabel('Wait for Done')).toHaveValue('300')
  await expect(guest.getByLabel('Wait for Done')).toBeDisabled()

  // Turning the drink check off for the game removes the strip for everyone.
  const tracking = host.getByLabel(/Show who is drinking/)
  await host.getByRole('button', { name: 'Close' }).click()
  await guest.getByRole('button', { name: 'Close' }).click()
  await host.getByRole('button', { name: /Mission Failed/ }).click()
  await expect(guest.locator('.cams li')).toHaveCount(2)
  await host.locator('.alert').click()
  await host.getByRole('button', { name: 'Settings' }).click()
  await tracking.uncheck()
  await expect(guest.locator('.cams')).toHaveCount(0)

  // Kept across a restart; reset puts looks and timing back but leaves the game rules.
  await host.reload()
  await host.getByRole('button', { name: /Resume|Rejoin/ }).click()
  await host.getByRole('button', { name: 'Settings' }).click()
  await expect(host.getByLabel(/^Video size/)).toHaveValue('220')
  await expect(host.getByLabel(/^Stay on screen/)).toHaveValue('4')
  await expect(tracking).not.toBeChecked()
  await host.getByText('Advanced').click()
  await host.getByRole('button', { name: 'Reset all looks and timing' }).click()
  await expect(host.getByLabel(/^Video size/)).toHaveValue('212')
  await expect(host.getByLabel(/^Stay on screen/)).toHaveValue('10')
  // A reset can be taken back, as can the change before it.
  const undo = host.getByRole('button', { name: /Undo last settings change/ })
  await undo.click()
  await expect(host.getByLabel(/^Video size/)).toHaveValue('220')
  await expect(host.getByLabel(/^Stay on screen/)).toHaveValue('4')
  await undo.click()
  await expect(host.getByLabel(/^Stay on screen/)).toHaveValue('10')
  await undo.click()
  await expect(host.getByLabel(/^Video size/)).toHaveValue('212')
  await expect(undo).toBeDisabled()
  await expect(tracking).not.toBeChecked()
  await expect(host.getByLabel('Wait for Done')).toHaveValue('300')
})

test('arrange mode lets the cameras be dragged and resized', async () => {
  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gg-'))}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1' },
  })
  const main = await app.firstWindow()
  await main.getByLabel('Your name').fill('Art')
  await main.getByRole('button', { name: 'Host game' }).click()
  const [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await expect(overlay.locator('.scores li')).toContainText(['Art'])
  await expect(overlay.locator('.cams')).toHaveCount(0)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await expect(overlay.locator('.cams')).toHaveCount(0)
  await overlay.getByRole('button', { name: /Arrange/ }).click()
  const strip = overlay.locator('.cams')
  const video = overlay.locator('.cams .nocam')
  await expect(strip).toContainText('Cameras appear here')
  const drag = async (selector: string, dx: number, dy: number) => {
    const b = (await overlay.locator(selector).boundingBox())!
    await overlay.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await overlay.mouse.down()
    await overlay.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 })
    await overlay.mouse.up()
  }
  const before = (await strip.boundingBox())!
  await drag('.cam-handle', -200, -150)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.x - before.x)).toBe(-200)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.y - before.y)).toBe(-150)
  const width = (await video.boundingBox())!.width
  await drag('.cam-resize', 60, 0)
  await expect.poll(async () => Math.round((await video.boundingBox())!.width - width)).toBe(60)
  // Dropped where the toolbar is, the toolbar moves aside and the handle can still be grabbed.
  const toolbar = overlay.getByRole('toolbar', { name: 'Arrange overlay' })
  const bar = (await toolbar.boundingBox())!
  const handle = (await overlay.locator('.cam-handle').boundingBox())!
  await drag('.cam-handle', bar.x + bar.width / 2 - (handle.x + handle.width / 2), bar.y + bar.height / 2 - (handle.y + handle.height / 2))
  await expect
    .poll(() => overlay.evaluate(() => {
      const box = document.querySelector('.cam-handle')!.getBoundingClientRect()
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.className
    }))
    .toBe('cam-handle')
  // Dragged far off, it stops at the edge.
  await drag('.cam-handle', -4000, -4000)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.x)).toBe(0)
  await expect.poll(async () => Math.round((await strip.boundingBox())!.y)).toBe(0)
  await drag('.cam-handle', 500, 300)
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/arrange.png` })
  // The main window holds the saved values.
  await main.getByRole('button', { name: 'Settings' }).click()
  await expect(main.getByLabel(/^Video size/)).toHaveValue('272')
  if (process.env.SHOTS) await main.screenshot({ path: `${process.env.SHOTS}/settings.png` })

  // Locked again, adjusting a slider previews the result for a few seconds.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'passive')
  })
  await expect(strip).toHaveCount(0)
  await expect(overlay.locator('.splash')).toHaveCount(0)
  await main.getByLabel(/^Video size/).fill('120')
  await main.getByLabel(/^Overlay popup size/).fill('0.7')
  await expect(strip).toContainText('Cameras appear here')
  await expect(overlay.locator('.splash')).toContainText('Popups appear here')
  await expect(strip).toHaveCount(0, { timeout: 6000 })
  await expect(overlay.locator('.splash')).toHaveCount(0)
  await app.close()
})
