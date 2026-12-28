import { useState } from 'preact/hooks'
import { act, type AppState } from '../app/controller'
import { describeSips, drinksFromSips } from '../core/format'
import { verdict, voters, type Meeting } from '../core/meetings'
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
  const [small, setSmall] = useState(false)
  const snap = app.view!.snap!
  const { players } = snap.game
  const accused = players.find((p) => p.id === meeting.about)
  const jury = voters(meeting, snap.online).filter((id) => players.some((p) => p.id === id))
  const iVote = !!accused && jury.includes(app.meId)
  const mine = meeting.votes[app.meId]
  const vote = (yes: boolean) => act({ type: 'vote', yes, id: meeting.id })
  const propose = (about: string, sips = meeting.sips) => act({ type: 'propose', about, sips })
  const yes = jury.filter((id) => meeting.votes[id]).length
  const needed = meeting.unanimous ? jury.length : Math.floor(jury.length / 2) + 1

  return (
    <section class={`meeting ${floating ? 'floating' : 'card'} ${small ? 'small' : ''}`} data-hit data-direct aria-label="Team meeting">
      <header>
        <h2>Team meeting</h2>
        <button class="ghost" onClick={() => setSmall(!small)}>{small ? 'Open' : 'Shrink'}</button>
      </header>
      {!small && <p class="reason">{meeting.reason} <b>Show your bottles!</b></p>}
      <ul class="bottles">
        {players.map((p) => {
          const stream = p.id === app.meId ? camera : peers.get(p.id)?.live ? peers.get(p.id)!.stream : null
          const said = meeting.votes[p.id]
          return (
            <li key={p.id} data-player={p.name} class={p.id === meeting.about ? 'accused' : ''}>
              {stream ? <Video stream={stream} mirror={p.id === app.meId} /> : <div class="nocam" aria-hidden="true">🍷</div>}
              <button aria-pressed={p.id === meeting.about} title={`Make it about ${p.name}`} onClick={() => propose(p.id)}>
                {p.name} <small>{drinksFromSips(p.sips)}</small>
              </button>
              {said !== undefined && jury.includes(p.id) && <span class={`stamp ${said ? 'aye' : 'nay'}`}>{said ? 'Aye' : 'Nay'}</span>}
            </li>
          )
        })}
      </ul>
      {problem && <p class="status bad">{problem}</p>}
      {accused ? (
        <div class="motion">
          <p>
            Should <b>{accused.name}</b> drink <b>{describeSips(meeting.sips)}</b>?
          </p>
          {!small && (
            <p class="row">
              <button aria-label="5 sips fewer" disabled={meeting.sips <= 1} onClick={() => propose(accused.id, meeting.sips - 5)}>−5</button>
              <button aria-label="5 sips more" onClick={() => propose(accused.id, meeting.sips === 1 ? 5 : meeting.sips + 5)}>+5</button>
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
          <small>{verdict(meeting, snap.online) === null && `${yes} of ${needed} ayes needed${meeting.unanimous ? ', from everyone' : ''}`}</small>
        </div>
      ) : (
        <p class="motion">Tap a name to put them to the vote.</p>
      )}
      <button class="ghost" onClick={() => act({ type: 'adjourn' })}>End meeting</button>
    </section>
  )
}
