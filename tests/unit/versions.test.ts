import { describe, expect, it } from 'vitest'
// @ts-expect-error plain CommonJS from the desktop shell
import { newer, pickAsset } from '../../desktop/versions.cjs'

describe('updates', () => {
  it('compares versions by number, not text', () => {
    expect(newer('2.10.0', '2.9.3')).toBe(true)
    expect(newer('2.1.0', '2.1.0')).toBe(false)
    expect(newer('1.0.3', '2.0.0')).toBe(false)
  })
  it('picks the disk image for this processor', () => {
    const assets = [{ name: 'GGOverlay-Mac-x64-2.1.0.dmg' }, { name: 'GGOverlay-Mac-arm64-2.1.0.dmg' }]
    expect(pickAsset(assets, 'arm64')).toBe(assets[1])
  })
})
