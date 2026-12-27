/**
 * Carries camera setup messages between the room and whichever window shows the video. The session
 * lives in the main window; video cannot cross windows, so the overlay talks WebRTC itself and only
 * its setup messages pass through here.
 */

const profile = new URLSearchParams(globalThis.location?.search).get('profile') ?? 'me'
const isOverlay = new URLSearchParams(globalThis.location?.search).get('view') === 'overlay'
const listeners = new Set<(data: unknown) => void>()
const channel = typeof location === 'undefined' ? null : new BroadcastChannel(`ggoverlay-cams-${profile}`)

export function onSignal(listener: (data: unknown) => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** A message from another device. Only the main window gets these. */
export function receiveSignal(data: unknown) {
  listeners.forEach((l) => l(data))
  channel?.postMessage({ in: data })
}

/** Set by the main window, which owns the room. */
let toRoom: ((data: unknown) => void) | null = null
export const connectRoom = (send: (data: unknown) => void) => void (toRoom = send)

export function sendToRoom(data: unknown) {
  if (isOverlay) channel?.postMessage({ out: data })
  else toRoom?.(data)
}

if (channel)
  channel.onmessage = ({ data }) => {
    if (isOverlay && 'in' in data) listeners.forEach((l) => l(data.in))
    else if (!isOverlay && 'out' in data) toRoom?.(data.out)
  }
