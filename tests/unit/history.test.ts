import { describe, expect, it } from 'vitest'
import { NO_HISTORY, record, undo } from '../../src/settings/history'
import type { Settings } from '../../src/app/store'

const start = { camSize: 100, popupSeconds: 10, cameras: 'off' } as Settings

describe('settings undo', () => {
  it('treats a slider drag as one step and takes steps back in order', () => {
    let h = record(NO_HISTORY, start, { camSize: 110 }, 0)
    h = record(h, { ...start, camSize: 110 }, { camSize: 120 }, 500)
    h = record(h, { ...start, camSize: 120 }, { popupSeconds: 4 }, 600)
    expect(h.steps).toHaveLength(2)
    const first = undo(h, { ...start, camSize: 120, popupSeconds: 4, cameras: 'share' })!
    expect(first.settings).toMatchObject({ camSize: 120, popupSeconds: 10, cameras: 'share' })
    expect(undo(first.history, first.settings)!.settings.camSize).toBe(100)
  })

  it('ignores camera choices and changes to nothing', () => {
    expect(record(NO_HISTORY, start, { cameras: 'share' }, 0)).toBe(NO_HISTORY)
    expect(record(NO_HISTORY, start, { camSize: 100 }, 0)).toBe(NO_HISTORY)
    expect(undo(NO_HISTORY, start)).toBeNull()
  })
})
