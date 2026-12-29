import { RELAY_URL } from './ports'
import { expect, test, type Page } from '@playwright/test'

const RELAY = `relays=${RELAY_URL}`
const errors: string[] = []

async function enter(page: Page, name: string, hash = '') {
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`/?${RELAY}${hash}`)
  await page.getByLabel('Your name').fill(name)
}
const sipsOf = (page: Page, name: string) => page.locator('.player', { hasText: name }).locator('small').last()

test('two devices play, undo, edit rules and survive the host leaving', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  const guest = await (await browser.newContext({ viewport: { width: 375, height: 700 } })).newPage()

  await enter(host, 'Hanna')
  await host.getByLabel('Ruleset').selectOption({ label: 'Broforce (8 rules)' })
  await host.getByRole('button', { name: 'Host game' }).click()
  const code = await host.locator('.code-chip').innerText().then((t) => t.slice(0, 9))

  // A new player arriving by invite link only has to type a name.
  await enter(guest, 'Gus', `#join=${code.replace('-', '')}`)
  await expect(guest.getByLabel('Room code')).toHaveValue(code)
  await guest.getByRole('button', { name: 'Join' }).click()
  await expect(guest.locator('.player')).toHaveCount(2)
  await expect(host.locator('.player')).toHaveCount(2)

  // The guest reports a death for the host.
  await guest.getByRole('button', { name: /Someone is killed/ }).click()
  await guest.locator('.player', { hasText: 'Hanna' }).click()
  await expect(sipsOf(host, 'Hanna')).toContainText('2 sips')
  await expect(sipsOf(guest, 'Hanna')).toContainText('2 sips')
  await expect(host.locator('.alert')).toContainText('2 sips')
  await host.locator('.alert').click()

  await host.getByRole('button', { name: 'Undo' }).first().click()
  await expect(sipsOf(guest, 'Hanna')).toContainText('0 sips')

  // Player first, then the rule. Everyone is told, including those who do not drink.
  await host.locator('.player', { hasText: 'Gus' }).click()
  await host.getByRole('button', { name: /Team-Kills/ }).click()
  await expect(guest.locator('.alert')).toContainText('5 sips')
  await expect(host.locator('.announce')).toContainText('Gus drinks 5 sips')
  await guest.locator('.alert').click()
  await host.getByRole('button', { name: 'Undo' }).first().click()
  await expect(sipsOf(guest, 'Gus')).toContainText('0 sips')

  await host.getByRole('button', { name: /Mission Failed/ }).click()
  await expect(sipsOf(guest, 'Gus')).toContainText('5 sips')
  await guest.locator('.alert').click()

  // A refresh keeps the guest's identity and score.
  await guest.reload()
  await guest.getByRole('button', { name: /Rejoin/ }).click()
  await expect(guest.locator('.player')).toHaveCount(2)
  await expect(sipsOf(guest, 'Gus')).toContainText('5 sips')

  // The host disappears; the guest takes over.
  await host.close()
  await expect(guest.getByRole('button', { name: 'Take over as host' })).toBeVisible({ timeout: 40_000 })
  await guest.getByRole('button', { name: 'Take over as host' }).click()
  await guest.getByRole('button', { name: /Mission Complete/ }).click()
  await expect(sipsOf(guest, 'Gus')).toContainText('20 sips')
  expect(errors).toEqual([])
})

test('make a ruleset, share it by link, and pick it up on another device', async ({ browser }) => {
  const author = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage()
  await enter(author, 'Ada')
  await author.getByRole('button', { name: /Rulesets/ }).click()
  await author.getByRole('button', { name: 'New' }).click()
  await author.getByLabel('Name').fill('Chess Night')
  await author.getByLabel('When…').fill('Blunders the queen')
  await author.getByRole('button', { name: 'Save' }).click()
  await author.locator('.card', { hasText: 'Chess Night' }).getByRole('button', { name: 'Share / publish' }).click()
  await author.getByRole('button', { name: 'Copy share link' }).click()
  const link = await author.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain('#r=')

  const friend = await (await browser.newContext()).newPage()
  await friend.goto(`/?${RELAY}#${link.split('#')[1]}`)
  await friend.getByRole('button', { name: 'Review and save' }).click()
  await friend.getByRole('button', { name: 'Save' }).click()
  await expect(friend.getByRole('heading', { name: 'Chess Night' })).toBeVisible()
  expect(errors).toEqual([])
})

test('the overlay window mirrors the game and its palette fires rules', async ({ context }) => {
  const app = await context.newPage()
  await enter(app, 'Ola')
  await app.getByRole('button', { name: 'Host game' }).click()
  const overlay = await context.newPage()
  await overlay.goto(`/?view=overlay&${RELAY}`)
  await expect(overlay.locator('.scores li')).toContainText(['Ola'])

  // The boxes for sounds and music open on every system, stay while used, and close on a click elsewhere.
  const side = overlay.locator('.panel.side')
  for (const name of ['Soundboard', 'Spotify']) {
    await overlay.getByRole('button', { name }).click()
    await expect(side).toBeVisible()
    await side.click({ position: { x: 6, y: 6 } })
    await expect(side).toBeVisible()
    await overlay.mouse.click(640, 600)
    await expect(side).toHaveCount(0)
  }
  await overlay.getByRole('button', { name: 'Soundboard' }).click()
  await overlay.getByRole('button', { name: 'Spotify' }).click()
  await expect(side).toContainText('Start a Jam')
  await overlay.getByRole('button', { name: 'Spotify' }).click()
  await expect(side).toHaveCount(0)
})

test('turn a chatbot reply into a ruleset', async ({ page }) => {
  await enter(page, 'Ivy')
  await page.getByRole('button', { name: /Rulesets/ }).click()
  await page.getByRole('button', { name: 'Make with AI' }).click()
  await page.getByLabel('Chatbot answer').fill('All set!\n```json\n{"name":"Golf","rules":[{"type":"one","trigger":"Hits water","sips":2}]}\n```')
  await page.getByRole('button', { name: 'Add to my library' }).click()
  await expect(page.getByRole('heading', { name: 'Golf' })).toBeVisible()
  expect(errors).toEqual([])
})

test('upload a sound and play it from the board', async ({ page }) => {
  await enter(page, 'Sol')
  await page.getByRole('button', { name: 'Host game' }).click()
  await page.getByRole('button', { name: /Sounds/ }).click()
  // A tenth of a second of silence as a WAV.
  const wav = Buffer.alloc(844)
  wav.write('RIFF', 0); wav.writeUInt32LE(836, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(800, 40); wav.fill(128, 44)
  await page.getByLabel(/Add clips/).setInputFiles({ name: 'boing.wav', mimeType: 'audio/wav', buffer: wav })
  await page.getByRole('button', { name: /boing/ }).click()
  expect(errors).toEqual([])
})

test('a Spotify Jam link is shared with the room and taken back', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  const guest = await (await browser.newContext({ viewport: { width: 375, height: 700 } })).newPage()
  errors.length = 0
  await enter(host, 'Hanna')
  await host.getByRole('button', { name: 'Host game' }).click()
  const code = await host.locator('.code-chip').innerText().then((t) => t.slice(0, 9))
  await enter(guest, 'Gus', `#join=${code.replace('-', '')}`)
  await guest.getByRole('button', { name: 'Join' }).click()
  await expect(host.locator('.player')).toHaveCount(2)

  await host.getByRole('button', { name: '🎵 Jam' }).click()
  await host.getByLabel('Spotify Jam link').fill('https://evil.example/jam')
  await host.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(host.getByText('That is not a Jam link')).toBeVisible()
  await host.getByLabel('Spotify Jam link').fill('https://spotify.link/ZlnQyFbuLIb')
  await host.getByRole('button', { name: 'Share', exact: true }).click()
  await host.getByRole('button', { name: 'Close' }).click()

  await expect(guest.locator('.card', { hasText: 'Hanna shared a Spotify Jam' })).toBeVisible()
  await guest.context().route('https://spotify.link/**', (route) => route.fulfill({ contentType: 'text/html', body: 'jam' }))
  const popup = guest.waitForEvent('popup')
  await guest.getByRole('button', { name: 'Join Jam' }).click()
  expect((await popup).url()).toBe('https://spotify.link/ZlnQyFbuLIb')

  await guest.getByRole('button', { name: 'Stop sharing' }).click()
  await expect(host.getByRole('button', { name: 'Join Jam' })).toHaveCount(0)
  expect(errors).toEqual([])
})
