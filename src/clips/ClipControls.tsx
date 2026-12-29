import { useEffect, useState } from 'preact/hooks'
import { pressClip, updateSettings, useApp } from '../app/controller'
import { OpenSettings } from '../app/OpenSettings'
import { NO_CLIPS } from './clips'
import { desktopClips, type ClipFolder } from './desktop'

/** The game screen's part: save a clip, or agree to be in a friend's. */
export function ClipCard() {
  const app = useApp()
  const c = app.clips ?? NO_CLIPS
  const ask = c.others.length > 0 && !app.settings.clipCamera
  if (!c.recording && !c.camera && !c.note && !c.problem && !ask) return null
  return (
    <div class="card" aria-label="Clips" role="group">
      {ask && (
        <>
          <p>📼 {c.others.join(' and ')} is recording clips. Your camera is only sent if a clip is saved.</p>
          <button onClick={() => updateSettings({ clipCamera: true })}>Include my camera</button>
        </>
      )}
      {c.recording && (
        <div class="row">
          <button class="primary" onClick={pressClip}>📼 Save clip</button>
          {desktopClips && <button onClick={() => desktopClips!.openFolder()}>Open clips folder</button>}
        </div>
      )}
      {c.camera && <p class="muted">● Your camera is on for clips{c.others.length > 0 && ` (${c.others.join(', ')})`}.</p>}
      {c.note && <p role="status">{c.note}</p>}
      {c.problem && (
        <>
          <p class="status bad">{c.problem}</p>
          <OpenSettings pane="screen" />
        </>
      )}
    </div>
  )
}

/** Where clips are saved. A folder kept in step by Google Drive or OneDrive shares them. */
export function ClipFolderChoice() {
  const [folder, setFolder] = useState<ClipFolder | null>(null)
  useEffect(() => void desktopClips!.folder().then(setFolder), [])
  return (
    <>
      <p class="muted">
        Saving clips to <b>{folder?.path}</b>. Pick a shared Google Drive or OneDrive folder and the group gets every clip.
      </p>
      <div class="row">
        <button onClick={() => void desktopClips!.chooseFolder().then(setFolder)}>Save clips to…</button>
        {folder?.chosen && <button onClick={() => void desktopClips!.usualFolder().then(setFolder)}>Use my Videos folder</button>}
      </div>
    </>
  )
}

/** The overlay's part, beside the soundboard button, usable without waking the overlay. */
export function ClipButtons() {
  const app = useApp()
  const c = app.clips ?? NO_CLIPS
  const ask = c.others.length > 0 && !app.settings.clipCamera
  return (
    <>
      {ask && (
        <button data-direct title={`${c.others.join(' and ')} is recording clips`} onPointerDown={(e) => e.stopPropagation()} onClick={() => updateSettings({ clipCamera: true })}>
          📼 Include my camera?
        </button>
      )}
      {c.recording && (
        <button data-direct aria-label="Save clip" title={c.note || 'Save the last 30 seconds (Ctrl+Shift+S)'} onPointerDown={(e) => e.stopPropagation()} onClick={pressClip}>
          {c.note === 'Clip saved' ? '✓' : '📼'}
        </button>
      )}
      {!c.recording && c.camera && <span title="Your camera is on for clips">📼●</span>}
    </>
  )
}
