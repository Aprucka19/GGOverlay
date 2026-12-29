import { useState } from 'preact/hooks'
import { act, updateSettings, type AppState } from '../app/controller'
import { LIMITS } from '../app/store'
import { describeSips, drinksFromSips } from '../core/format'
import { verdict, voters, type Meeting } from '../core/meetings'
import { NoCamera } from './NoCamera'
import { Video } from './Video'
import type { Peer } from './mesh'
import './meeting.css'

interface Props {
  app: AppState
  meeting: Meeting
  peers: Map<string, Peer>
  camera: MediaStream | null
  problem: string
  floating: boolean
}

/** Everyone's camera, over the game, while the team decides what somebody drinks. */
export function MeetingRoom({ app, meeting, peers, camera, problem, floating }: Props) {
  // Over the game it has four sizes, kept for next time; in the window it is only open or shrunk.
  const [shrunk, setShrunk] = useState(false)
  const size = app.settings.meetingSize
  const small = floating ? size === 0 : shrunk
  const resize = (by: number) => updateSettings({ meetingSize: size + by })
  const snap = app.view!.snap!
  const { players } = snap.game
  const columns = Math.ceil(Math.sqrt(players.length))
  const accused = players.find((p) => p.id === meeting.about)
  const jury = voters(meeting, snap.online).filter((id) => players.some((p) => p.id === id))
  const iVote = (!!accused || !!meeting.clock) && jury.includes(app.meId)
  // The accused has no say in the punishment, in who gets it, or in when this ends.
  const onTrial = meeting.about === app.meId && jury.length > 0
  const mine = meeting.votes[app.meId]
  const vote = (yes: boolean) => act({ type: 'vote', yes, id: meeting.id, about: meeting.about, sips: meeting.sips })
  const propose = (about: string) => act({ type: 'propose', about, by: 0 })
  const adjust = (by: number) => (
    <button key={by} aria-label={`${describeSips(Math.abs(by))} ${by < 0 ? 'fewer' : 'more'}`} disabled={by < 0 && meeting.sips <= 1} onClick={() => act({ type: 'propose', about: meeting.about!, by })}>
      {by < 0 ? '−' : '+'}{Math.abs(by)}
    </button>
  )
  const yes = jury.filter((id) => meeting.votes[id]).length
  const decided = verdict(meeting, snap.online)

  return (
    <section class={`meeting ${floating ? 'floating' : 'card'} ${small ? 'small' : ''} ${floating && size > 1 ? 'roomy' : ''}`} data-size={size} style={{ '--cols': columns, '--rows': Math.ceil(players.length / columns) }} data-hit data-direct aria-label="Team meeting">
      <header>
        <h2>Team meeting</h2>
        {floating ? (
          <div class="row">
            <button disabled={size <= LIMITS.meetingSize[0]} onClick={() => resize(-1)}>Smaller</button>
            <button disabled={size >= LIMITS.meetingSize[1]} onClick={() => resize(1)}>Bigger</button>
          </div>
        ) : (
          <button class="ghost" onClick={() => setShrunk(!shrunk)}>{shrunk ? 'Open' : 'Shrink'}</button>
        )}
      </header>
      {!small && <p class="reason">{meeting.reason} {!meeting.clock && <b>Show your bottles!</b>}</p>}
      <ul class="bottles">
        {players.map((p) => {
          const stream = p.id === app.meId ? camera : peers.get(p.id)?.live ? peers.get(p.id)!.stream : null
          const said = meeting.votes[p.id]
          return (
            <li key={p.id} data-player={p.name} class={p.id === meeting.about ? 'accused' : ''}>
              {stream ? <Video stream={stream} mirror={p.id === app.meId} /> : <NoCamera player={p} peer={peers.get(p.id)} icon="🍷" />}
              <button aria-pressed={p.id === meeting.about} title={onTrial || meeting.clock ? undefined : `Make it about ${p.name}`} disabled={onTrial || !!meeting.clock} onClick={() => propose(p.id)}>
                {p.name} <small>{drinksFromSips(p.sips)}</small>
              </button>
              {said !== undefined && jury.includes(p.id) && <span class={`stamp ${said ? 'aye' : 'nay'}`}>{said ? 'Aye' : 'Nay'}</span>}
            </li>
          )
        })}
      </ul>
      {problem && <p class="status bad">{problem}</p>}
      {accused || meeting.clock ? (
        <div class="motion">
          <p>
            {accused ? (
              <>Should <b>{onTrial ? 'you' : accused.name}</b> drink <b>{describeSips(meeting.sips)}</b>?</>
            ) : meeting.clock === 'pause' ? 'Take a break and stop the clock?' : 'End the break and start the clock?'}
          </p>
          {!small && iVote && accused && (
            <p class="row punishment">
              <span>Punishment</span>
              {[-5, -1].map(adjust)}
              <b>{describeSips(meeting.sips)}</b>
              {[1, 5].map(adjust)}
              <small>Changing it restarts the vote.</small>
            </p>
          )}
          {iVote ? (
            <p class="row">
              <button class={mine === true ? 'primary' : ''} aria-pressed={mine === true} onClick={() => vote(true)}>Aye</button>
              <button class={mine === false ? 'primary' : ''} aria-pressed={mine === false} onClick={() => vote(false)}>Nay</button>
            </p>
          ) : (
            <p class="muted">{jury.length ? 'Your fate is in their hands.' : 'Nobody else is here to vote.'}</p>
          )}
          {jury.length > 0 && (
            <small>{decided === false ? (onTrial ? 'Not everyone agrees yet.' : 'Not everyone agrees. Change the punishment, change your vote, or end the meeting.') : `${yes} of ${jury.length} ayes. Everyone has to agree.`}</small>
          )}
        </div>
      ) : (
        <p class="motion">Tap a name to put them to the vote.</p>
      )}
      {!onTrial && <button class="ghost" onClick={() => act({ type: 'adjourn' })}>End meeting</button>}
    </section>
  )
}
