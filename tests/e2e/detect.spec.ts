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
    env: { ...process.env, GG_ALLOW_MULTIPLE: '1', HOME: home },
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

  const panel = main.locator('.auto-detect')
  await panel.locator('summary').click()
  await panel.getByLabel('Game on this computer').selectOption('sts2')
  await expect(panel.locator('summary')).toContainText('1 of 1 rules')
  // What was in the log before is history, not news.
  await main.waitForTimeout(600)
  await expect(panel.locator('li')).toHaveCount(0)

  appendFileSync(log, potion)
  await expect(panel.locator('li')).toContainText('Ivy had a potion.')
  await expect(main.locator('.player small').last()).toContainText('1 sip')
  await panel.getByRole('button', { name: 'Undo' }).click()
  await expect(panel.locator('li s')).toBeVisible()

  if (process.env.SHOTS) await main.screenshot({ path: `${process.env.SHOTS}/detect.png`, fullPage: true })
  await app.close()
})
