/**
 * Team meetings: someone is called out, everyone shows their bottle on camera, and the team votes
 * on what they drink. Pure, and owned by the host like the rest of the game.
 */

import type { Ruleset } from './types'

/** Whether a ruleset has meetings, so the button to call one belongs on screen. */
export const meets = (ruleset: Ruleset) => ruleset.rules.some((r) => r.type === 'meeting')

export interface Meeting {
  /** Tells one meeting from the next. */
  id: number
  reason: string
  /** Who the vote is about; missing until someone is named. */
  about?: string
  /** Instead of a punishment, the vote is on stopping the clock or starting it again. */
  clock?: 'pause' | 'resume'
  sips: number
  votes: Record<string, boolean>
  startedAt: number
}

/** Cameras must not stay on all night because nobody pressed End. */
export const MEETING_MAX_MS = 15 * 60_000
export const MEETING_SIPS = 10

/** Who gets a vote: everyone here except the accused, if there is one. */
export const voters = (meeting: Meeting, online: string[]) => online.filter((id) => id !== meeting.about)

/** Everyone has to agree: true once they all have, false while anyone is against, otherwise null. */
export function verdict(meeting: Meeting, online: string[]): boolean | null {
  if (!meeting.about && !meeting.clock) return null
  const jury = voters(meeting, online)
  if (!jury.length) return null
  if (jury.some((id) => meeting.votes[id] === false)) return false
  return jury.every((id) => meeting.votes[id]) || null
}
