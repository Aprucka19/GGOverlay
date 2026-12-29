import { _electron, expect, test } from '@playwright/test'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const env = { ...process.env, GG_ALLOW_MULTIPLE: '1' } as Record<string, string>

/** The restart an update makes, without the download: quit, leave the note the updater leaves, start again. */
test('after an update the room, scores and overlay come back by themselves', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gg-'))
  const start = () => _electron.launch({ args: ['.', `--user-data-dir=${dir}`], env })
  let app = await start()
  let main = await app.firstWindow()
  await main.getByLabel('Your name').fill('Uma')
  await main.getByRole('button', { name: 'Host game' }).click()
  let [overlay] = await Promise.all([app.waitForEvent('window'), main.getByRole('button', { name: /Overlay off/ }).click()])
  await main.getByRole('button', { name: /Mission Failed/ }).click()
  await expect(overlay.locator('.cams li')).toHaveCount(1)
  const code = await main.locator('.code-chip').innerText()
  const score = await overlay.locator('.scores li').innerText()
  await main.waitForTimeout(500)
  await app.close()

  const note = join(dir, 'after-update.json')
  writeFileSync(note, JSON.stringify({ room: true, overlay: true, at: Date.now() }))
  app = await start()
  await expect.poll(() => app.windows().length, { timeout: 15_000 }).toBe(2)
  const isOverlay = (url: string) => url.includes('view=overlay')
  await expect.poll(() => app.windows().some((w) => isOverlay(w.url()))).toBe(true)
  overlay = app.windows().find((w) => isOverlay(w.url()))!
  main = app.windows().find((w) => !isOverlay(w.url()))!
  await expect(overlay.locator('.scores li')).toHaveText(score.replace(/\n/g, ''))
  await expect(main.locator('.code-chip')).toHaveText(code)
  // The drink I still owe is waiting, the main window is not in front of the game, and it happens once.
  await expect(overlay.locator('.cams').getByRole('button', { name: 'Done' })).toBeVisible()
  await expect(overlay.locator('.hud')).toHaveClass(/locked/)
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().includes('view=overlay'), w.isVisible()]).sort())
  await expect.poll(shown).toEqual([[false, false], [true, true]])
  expect(existsSync(note)).toBe(false)
  await app.close()

  // An ordinary start still asks first.
  app = await start()
  main = await app.firstWindow()
  await expect(main.getByRole('button', { name: 'Host game' })).toBeVisible()
  await main.waitForTimeout(1000)
  expect(app.windows()).toHaveLength(1)
  await app.close()
})
