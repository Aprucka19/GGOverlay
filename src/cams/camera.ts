import { updateSettings } from '../app/controller'
import type { Settings } from '../app/store'

export const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } }

export function cameraProblem(e: Error) {
  if (e.name === 'NotAllowedError') return 'Camera blocked. Allow it for GGOverlay in your system privacy settings, then restart.'
  // Windows gives one app the camera unless "Multi-app camera" is on for it.
  if (e.name === 'NotReadableError') return 'Another app has the camera to itself. On Windows 11, turn on Multi-app camera for it.'
  return `Camera unavailable (${e.name}).`
}

/** Saves the choice, and when sharing opens the camera once so the system asks now and not mid-drink. */
export async function chooseCameras(cameras: Settings['cameras']): Promise<string> {
  updateSettings({ cameras })
  if (cameras !== 'share') return ''
  try {
    ;(await navigator.mediaDevices.getUserMedia({ video: VIDEO })).getTracks().forEach((t) => t.stop())
    return ''
  } catch (e) {
    return cameraProblem(e as Error)
  }
}
