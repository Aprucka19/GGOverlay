import { _electron, expect, test } from '@playwright/test'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = () => mkdtempSync(join(tmpdir(), 'gg-'))

test('rules fire from the game log once turned on, and can be undone', async () => {
  test.skip(process.platform !== 'darwin', 'fakes the macOS game folder')
  const home = temp()
  const logs = join(home, 'Library', 'Application Support', 'SlayTheSpire2', 'logs')
  mkdirSync(logs, { recursive: true })
  const log = join(logs, 'godot.log')
  const potion = '[INFO] Player 1 using potion WEAK_POTION (targeting Nibbit (index 1))\n'
  writeFileSync(log, potion)

  const app = await _electron.launch({
    args: ['.', `--user-data-dir=${temp()}`],
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1', HOME: home, GG_DETECT_RUNNING: '1' },
  })
  const main = await app.firstWindow()
  await main.evaluate(() => {
    localStorage.setItem('gg.me.settings', JSON.stringify({ relays: ['ws://localhost:7447'] }))
    const rules = [{ id: 'r3', type: 'one', trigger: 'Uses a potion', message: '{player} had a potion.', sips: 1 }]
    localStorage.setItem('gg.me.library', JSON.stringify([{ id: 'spire', ruleset: { name: 'Spire', rules } }]))
  })
  await main.reload()
  await main.getByLabel('Your name').fill('Ivy')
  await main.getByLabel('Ruleset').selectOption({ label: 'Spire (1 rules)' })
  await main.getByRole('button', { name: 'Host game' }).click()

  const strip = main.locator('.connections-strip')
  await expect(strip).toContainText('Ivy: Not set up')
  await strip.click()
  const panel = main.locator('.connections')
  await panel.getByLabel('Your game on this computer').selectOption('sts2')
  await expect(panel).toContainText('1 of 1 rules fire automatically')
  await expect(panel.locator('.people li')).toContainText('Connected')
  // What was in the log before is history, not news.
  await main.waitForTimeout(600)
  await expect(panel.locator('.fired li')).toHaveCount(0)

  appendFileSync(log, potion)
  await expect(panel.locator('.fired li')).toContainText('Ivy had a potion.')
  await expect(main.locator('.player small').last()).toContainText('1 sip')
  await panel.getByRole('button', { name: 'Undo' }).click()
  await expect(panel.locator('.fired li s')).toBeVisible()
  if (process.env.SHOTS) await main.screenshot({ path: `${process.env.SHOTS}/connections.png` })
  await main.getByRole('button', { name: 'Close' }).click()
  await expect(strip).toContainText('Ivy: Connected')

  // The overlay has its own way to all of it.
  const opened = app.waitForEvent('window')
  await main.getByRole('button', { name: /Overlay off/ }).click()
  const overlay = await opened
  await overlay.waitForSelector('.panel')
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('view=overlay'))!.webContents.send('overlay:command', 'interactive')
  })
  await overlay.getByRole('button', { name: /Settings & connections/ }).click()
  const control = overlay.getByRole('dialog', { name: 'GGOverlay settings' })
  await expect(control.locator('.people li')).toContainText('Connected')
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/control.png` })
  // A change made over the game reaches the window that does the watching.
  await control.getByLabel('Your game on this computer').selectOption('')
  await expect(strip).toContainText('Ivy: Not set up')
  await control.getByRole('button', { name: /Overlay$/ }).click()
  await expect(control.getByLabel('Corner')).toBeVisible()
  await app.close()
})

test('each player connects their own game, and everyone sees who has', async () => {
  const start = async (name: string) => {
    const app = await _electron.launch({
      args: ['.', `--user-data-dir=${temp()}`],
      env: { ...process.env, GG_ALLOW_MULTIPLE: '1', HOME: temp(), GG_DETECT_RUNNING: '0' },
    })
    const page = await app.firstWindow()
    await page.evaluate(() => localStorage.setItem('gg.me.settings', JSON.stringify({ relays: ['ws://localhost:7447'] })))
    await page.reload()
    await page.getByLabel('Your name').fill(name)
    return { app, page }
  }
  const host = await start('Ivy')
  await host.page.getByRole('button', { name: 'Host game' }).click()
  const code = (await host.page.locator('.code-chip').innerText()).split('\n')[0]
  const joiner = await start('Sam')
  await joiner.page.getByLabel('Room code').fill(code)
  await joiner.page.getByRole('button', { name: 'Join' }).click()

  await joiner.page.locator('.connections-strip').click()
  await joiner.page.getByLabel('Your game on this computer').selectOption('sts2')
  // The game is not running on the joiner's computer, and the host can see that.
  await expect(host.page.locator('.connections-strip')).toContainText('Sam: Game not running')
  await expect(host.page.locator('.connections-strip')).toContainText('Ivy: Not set up')
  await joiner.app.close()
  await host.app.close()
})
