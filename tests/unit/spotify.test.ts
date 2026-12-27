import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { parse, request } = createRequire(import.meta.url)('../../desktop/spotify.cjs')
const line = (...fields: (string | number)[]) => fields.join('\u001f') + '\n'

describe('local Spotify control', () => {
  it('reads what the script prints', () => {
    expect(parse(line('paused', 'Iris | Live', 'Goo Goo Dolls', 'Dizzy', 289533, 234040, 53, 'https://i.scdn.co/image/x'))).toEqual({
      status: 'paused',
      title: 'Iris | Live',
      artist: 'Goo Goo Dolls',
      album: 'Dizzy',
      durationMs: 289533,
      positionMs: 234040,
      volume: 53,
      art: 'https://i.scdn.co/image/x',
    })
    expect(parse(line('playing', 'Local file', '', '', 1000, 0, 100, 'missing value')).art).toBe('')
    expect(parse('closed\n')).toEqual({ status: 'closed' })
  })

  it('only builds the commands it knows, with numbers passed as arguments', () => {
    expect(request('volume', 250).args).toEqual(['100'])
    expect(request('seek', -5).args).toEqual(['0'])
    expect(request('next').args).toEqual([])
    expect(request('seek', '1); do shell script "x"')).toBeNull()
    expect(request('toString')).toBeNull()
    expect(request('quit')).toBeNull()
    expect(request('playpause').source).toContain('is not running')
  })
})
