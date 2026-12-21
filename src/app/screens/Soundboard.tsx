import { useEffect, useState } from 'preact/hooks'
import { clipFromFile, listClips, onClipsChanged, removeClip, saveClip, type Clip } from '../../sounds/clips'
import { playSound, updateSettings, useApp } from '../controller'

function useClips() {
  const [clips, setClips] = useState<Clip[]>([])
  useEffect(() => {
    const load = () => void listClips().then(setClips)
    load()
    return onClipsChanged(load)
  }, [])
  return clips
}

export function ClipGrid() {
  const clips = useClips()
  if (!clips.length) return <p class="muted">No sounds yet. Add some from Sounds in the main window.</p>
  return (
    <ul class="clips">
      {clips.map((c) => (
        <li key={c.id}>
          <button onClick={() => void playSound(c.id)}>
            <span aria-hidden="true">{c.emoji}</span> {c.name}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The full soundboard in the main window and on phones: play, add, remove and volume. */
export function Soundboard() {
  const app = useApp()
  const clips = useClips()
  const [emoji, setEmoji] = useState('🔊')
  const [problem, setProblem] = useState('')
  const volume = app.settings.soundboard

  const add = async (files: FileList | null) => {
    setProblem('')
    for (const file of files ?? []) {
      try {
        await saveClip(await clipFromFile(file, file.name.replace(/\.\w+$/, ''), emoji))
      } catch (e) {
        setProblem(`${file.name}: ${(e as Error).message}`)
      }
    }
  }
  const mine = clips.filter((c) => !c.builtIn)

  return (
    <>
      <ClipGrid />
      <label>
        Volume {Math.round(volume * 100)}%
        <input type="range" min="0" max="1" step="0.05" value={volume} onInput={(e) => updateSettings({ soundboard: Number(e.currentTarget.value) })} />
      </label>
      <div class="row">
        <label>Icon<input class="short" value={emoji} maxLength={8} onInput={(e) => setEmoji(e.currentTarget.value)} /></label>
        <label class="grow">
          Add clips (mp3, ogg, wav; up to 8 s)
          <input type="file" accept="audio/*" multiple onChange={(e) => (void add(e.currentTarget.files), (e.currentTarget.value = ''))} />
        </label>
      </div>
      {problem && <p class="notice">{problem}</p>}
      {mine.length > 0 && (
        <details>
          <summary>Remove clips</summary>
          <ul class="plain">
            {mine.map((c) => (
              <li class="row" key={c.id}>
                <span class="grow">{c.emoji} {c.name}</span>
                <button onClick={() => void removeClip(c.id)}>Remove</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
