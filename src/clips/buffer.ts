/** Which encoded pieces a clip is made of. Pure, so it is unit tested. Times are in microseconds. */

export const CLIP_US = 30_000_000
/** Kept beyond the clip, so there is always a key frame to start it from. */
const SPARE_US = 3_000_000

export interface Piece {
  t: number
  /** A picture that can be decoded on its own. */
  key: boolean
}

/** Drops, in place, what is too old to be in any clip saved from now on. */
export function trim(pieces: Piece[], now: number) {
  let old = 0
  while (old < pieces.length && pieces[old].t < now - CLIP_US - SPARE_US) old++
  if (old) pieces.splice(0, old)
}

/** Where a clip ending `now` starts: the last key frame at least 30 seconds back, else the first there is. */
export function clipStart(video: Piece[], now: number): number | null {
  let start: number | null = null
  for (const p of video) {
    if (!p.key) continue
    if (start !== null && p.t > now - CLIP_US) break
    start = p.t
  }
  return start
}
