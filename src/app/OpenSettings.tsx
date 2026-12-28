import { desktop, type SettingsPane } from './desktop'

const LABEL: Record<SettingsPane, string> = { camera: 'camera', screen: 'screen recording', automation: 'automation' }

/** Jumps to the system page where a blocked permission is switched on. */
export function OpenSettings({ pane }: { pane: SettingsPane }) {
  // Windows has a page for the camera only; Linux has none to link to.
  const has = desktop && (desktop.platform === 'darwin' || (desktop.platform === 'win32' && pane === 'camera'))
  if (!has) return null
  return (
    <button data-direct onClick={() => desktop!.openSettings(pane)}>
      ⚙️ Open {LABEL[pane]} settings
    </button>
  )
}
