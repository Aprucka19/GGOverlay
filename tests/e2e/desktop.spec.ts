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
  await overlay.keyboard.press('4') // Anything Night: "The team fails"
  await expect(overlay.locator('.scores b')).toHaveText('0.2')
  await expect(overlay.locator('.splash')).toContainText('3 sips')
  await expect(main.locator('.player small').last()).toContainText('3 sips')

  if (process.env.SHOTS) {
    await overlay.screenshot({ path: `${process.env.SHOTS}/overlay.png`, omitBackground: true })
    await main.screenshot({ path: `${process.env.SHOTS}/desktop.png` })
  }
  expect(errors).toEqual([])
  await app.close()
})
