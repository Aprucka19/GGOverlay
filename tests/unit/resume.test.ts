import { mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const { save, take } = createRequire(import.meta.url)('../../desktop/resume.cjs')

it('goes back into the room once after an update, and not much later', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gg-'))
  expect(take(dir)).toBeNull()
  save(dir, { room: true, overlay: true })
  expect(take(dir)).toMatchObject({ room: true, overlay: true })
  expect(take(dir)).toBeNull()
  save(dir, { room: false, overlay: true })
  expect(take(dir)).toMatchObject({ room: false, overlay: false })
  save(dir, { room: true, overlay: true }, Date.now() - 3600_000)
  expect(take(dir)).toBeNull()
})
