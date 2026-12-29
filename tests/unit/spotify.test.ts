import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { apply, newGame, upsertPlayer } from '../../src/core/engine'
import { cleanJam, jamLink } from '../../src/core/jam'
import { sanitizeRuleset } from '../../src/core/rulesets'

const { parse, request, jamLink: desktopJamLink } = createRequire(import.meta.url)('../../desktop/spotify.cjs')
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

describe('Spotify Jam links', () => {
  const ruleset = sanitizeRuleset({ format: 'ggoverlay/ruleset', version: 2, name: 'T', rules: [{ id: 'r', type: 'all', trigger: 't', message: 'm', sips: 1 }] })
  const good = ['https://spotify.link/ZlnQyFbuLIb', 'https://open.spotify.com/socialsession/1a2B3c4D5e6F_-7g']
  const bad = [
    'http://spotify.link/ZlnQyFbuLIb',
    'spotify:socialsession:1a2B3c4D5e6F',
    'https://spotify.link.evil.example/ZlnQyFbuLIb',
    'https://evil.example/?u=https://spotify.link/ZlnQyFbuLIb',
    'https://spotify.link@evil.example/ZlnQyFbuLIb',
    'https://evil@spotify.link/ZlnQyFbuLIb',
    'https://spotify.link:8443/ZlnQyFbuLIb',
    'https://spotify.link/',
    'https://spotify.link/a/b',
    'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
    'https://open.spotify.com/socialsession/../redirect',
    'javascript:alert(1)',
    'file:///etc/passwd',
    '',
    null,
    42,
  ]

  it('accepts only invite links, in the app and in the desktop process alike', () => {
    for (const url of good) expect([jamLink(url), desktopJamLink(url)]).toEqual([url, url])
    for (const url of bad) expect([url, jamLink(url), desktopJamLink(url)]).toEqual([url, null, null])
  })

  it('finds the link in whatever was copied with it', () => {
    const url = 'https://spotify.link/jH1zNjsQf9b'
    const copied = [`Join my Jam on Spotify ${url}`, `${url}\n${url}`, `\u200b${url}\u2060`, `\ufeff${url}`, `<${url}>`, `"${url}"`, `(${url}).`, `Jam: ${url}!`, 'spotify.link/jH1zNjsQf9b', `<a href="${url}?si=1">Jam</a>`]
    for (const text of copied) expect([text, jamLink(text), desktopJamLink(text)]).toEqual([text, url, url])
  })

  it('drops the query, which can redirect a short link', () => {
    const url = ' https://spotify.link/abc123?$fallback_url=https://evil.example#x '
    expect(jamLink(url)).toBe('https://spotify.link/abc123')
    expect(desktopJamLink(url)).toBe('https://spotify.link/abc123')
  })

  it('is shared with the room and taken back, refusing other links', () => {
    let state = upsertPlayer(newGame(ruleset, 0), 'a', 'Ada', 1)
    expect(apply(state, 'a', { type: 'jam', url: 'https://evil.example/x' }, 1)).toBe(state)
    expect(apply(state, 'stranger', { type: 'jam', url: good[0] }, 1)).toBe(state)
    state = apply(state, 'a', { type: 'jam', url: good[0] }, 1)
    expect(state.jam).toEqual({ url: good[0], by: 'a' })
    expect(state.log.at(-1)).toMatchObject({ kind: 'info', message: 'Ada shared a Spotify Jam.' })
    expect(apply(state, 'a', { type: 'jam', url: good[0] }, 2)).toBe(state)
    expect(apply(state, 'a', { type: 'reset' }, 2).jam).toEqual(state.jam)
    expect(apply(state, 'a', { type: 'jam', url: null }, 2).jam).toBeUndefined()
    expect(cleanJam({ url: 'https://evil.example', by: 'a' })).toBeUndefined()
  })
})
