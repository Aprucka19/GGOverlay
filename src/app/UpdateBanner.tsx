import { useEffect, useState } from 'preact/hooks'
import { desktop, type Update } from './desktop'

export function UpdateBanner() {
  const [update, setUpdate] = useState<Update | null>(null)
  useEffect(() => {
    if (!desktop) return
    void desktop.currentUpdate().then(setUpdate)
    return desktop.onUpdate(setUpdate)
  }, [])
  if (!update) return null
  const busy = update.status === 'downloading'
  const label = update.mode === 'restart' ? 'Restart and update' : update.mode === 'reinstall' ? 'Update and reopen' : 'Get it'
  return (
    <section class="card update" role="status">
      <p>
        <b>Version {update.version} is available.</b>{' '}
        {busy ? 'Downloading…' : update.mode === 'restart' ? 'It will also install when you quit.' : ''}
      </p>
      {update.error && <p class="muted">{update.error} Try again, or download it from GitHub.</p>}
      <button class="primary" disabled={busy} onClick={() => desktop!.applyUpdate()}>{label}</button>
    </section>
  )
}
