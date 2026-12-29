/** A Spotify Jam someone started in Spotify and shared with the room. */
export interface Jam {
  url: string
  /** Player id of whoever shared it. */
  by: string
}

/**
 * The Jam invite in what was pasted, or null. Spotify and chat apps copy more than the link: a sentence,
 * brackets, invisible characters. desktop/spotify.cjs holds the same rule.
 */
export function jamLink(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 4000) return null
  for (const word of input.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').split(/[\s<>"'“”‘’()[\]]+/)) {
    const url = invite(word.replace(/[.,;:!?…]+$/, '').replace(/^(?=(spotify\.link|open\.spotify\.com)\/)/i, 'https://'))
    if (url) return url
  }
  return null
}

/**
 * The link if it is one of the two forms a Jam invite takes, else null. Another player's text ends up
 * opened on this computer, so anything else is refused, and the query is dropped: short links accept
 * parameters that change where they lead.
 */
function invite(link: string): string | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const ok =
    (url.hostname === 'spotify.link' && /^\/[A-Za-z0-9]{4,40}\/?$/.test(url.pathname)) ||
    (url.hostname === 'open.spotify.com' && /^\/socialsession\/[A-Za-z0-9_-]{8,100}\/?$/.test(url.pathname))
  return ok ? `https://${url.hostname}${url.pathname}` : null
}

/** For state received from another device. */
export function cleanJam(jam: Jam | undefined): Jam | undefined {
  const url = jamLink(jam?.url)
  return url ? { url, by: String(jam!.by).slice(0, 64) } : undefined
}
