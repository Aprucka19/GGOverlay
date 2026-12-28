import { updateSettings } from '../app/controller'
import { desktop } from '../app/desktop'
import type { Settings } from '../app/store'

export const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } }

/** A meeting can fill the screen, so its picture is sharper. */
export const MEETING_VIDEO = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20, max: 24 } }

/** getUserMedia, once the system has agreed. A refusal reads the same as the browser's own. */
export async function openCamera() {
  if (desktop && !(await desktop.cameraAccess())) throw new DOMException('refused', 'NotAllowedError')
  return navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false })
}

export const BLOCKED = 'Camera blocked. Allow it for GGOverlay in your system privacy settings, then restart.'

export function cameraProblem(e: Error) {
  if (e.name === 'NotAllowedError') return BLOCKED
  // Windows gives one app the camera unless "Multi-app camera" is on for it.
  if (e.name === 'NotReadableError') return 'Another app has the camera to itself. On Windows 11, turn on Multi-app camera for it.'
  return `Camera unavailable (${e.name}).`
}

/** Saves the choice, and when sharing opens the camera once so the system asks now and not mid-drink. */
export async function chooseCameras(cameras: Settings['cameras']): Promise<string> {
  updateSettings({ cameras })
  if (cameras !== 'share') return ''
  try {
    ;(await openCamera()).getTracks().forEach((t) => t.stop())
    return ''
  } catch (e) {
    return cameraProblem(e as Error)
  }
}
