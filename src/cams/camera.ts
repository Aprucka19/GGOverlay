import { updateSettings } from '../app/controller'
import { desktop } from '../app/desktop'
import { loadSettings, type Settings } from '../app/store'

export const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } }

/** A meeting can fill the screen, so its picture is sharper. */
export const MEETING_VIDEO = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20, max: 24 } }

/** getUserMedia, once the system has agreed. A refusal reads the same as the browser's own. */
export async function openCamera(deviceId: string, size: MediaTrackConstraints = VIDEO) {
  if (desktop && !(await desktop.cameraAccess())) throw new DOMException('refused', 'NotAllowedError')
  return navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...size, deviceId: { exact: deviceId } } : size, audio: false })
}

export const BLOCKED = 'Camera blocked. Allow it for GGOverlay in your system privacy settings, then restart.'

export function cameraProblem(e: Error) {
  if (e.name === 'NotAllowedError') return BLOCKED
  // Never fall back to another camera: it could show a room the player meant to keep private.
  if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') return 'That camera was not found. Pick another in Settings.'
  // Windows gives one app the camera unless "Multi-app camera" is on for it.
  if (e.name === 'NotReadableError') return 'Another app has the camera to itself. Pick another in Settings, such as OBS Virtual Camera, or on Windows 11 turn on Multi-app camera for it.'
  return `Camera unavailable (${e.name}).`
}

/** Saves the choice, and when sharing opens the camera once so the system asks now and not mid-drink. */
export async function chooseCameras(cameras: Settings['cameras'], cameraId = loadSettings().cameraId): Promise<string> {
  updateSettings({ cameras, cameraId })
  if (cameras !== 'share') return ''
  try {
    ;(await openCamera(cameraId)).getTracks().forEach((t) => t.stop())
    return ''
  } catch (e) {
    return cameraProblem(e as Error)
  }
}
