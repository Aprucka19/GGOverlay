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
  sips: number
  /** Everyone but the accused has to agree, not just most of them. */
  unanimous: boolean
  votes: Record<string, boolean>
  startedAt: number
}

/** Cameras must not stay on all night because nobody pressed End. */
export const MEETING_MAX_MS = 15 * 60_000
export const MEETING_SIPS = 10

/** Who gets a vote: everyone here except the accused. */
export const voters = (meeting: Meeting, online: string[]) => online.filter((id) => id !== meeting.about)

/** true or false once the vote cannot go the other way, otherwise null. */
export function verdict(meeting: Meeting, online: string[]): boolean | null {
  if (!meeting.about) return null
  const jury = voters(meeting, online)
  if (!jury.length) return null
  const yes = jury.filter((id) => meeting.votes[id] === true).length
  const no = jury.filter((id) => meeting.votes[id] === false).length
  const needed = meeting.unanimous ? jury.length : Math.floor(jury.length / 2) + 1
  if (yes >= needed) return true
  return no > jury.length - needed ? false : null
}
