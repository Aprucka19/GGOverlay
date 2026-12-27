import { useEffect, useRef } from 'preact/hooks'

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

// The overlay must keep the mouse while anything on it is being dragged.
let held = 0
const listeners = new Set<() => void>()
export const anyDrag = () => held > 0
export function onDragChange(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function hold(by: 1 | -1) {
  held += by
  listeners.forEach((l) => l())
}

/** Pointer handlers for drag handles. `begin` gets the handle, captures the starting values and returns what a movement does. */
export function useGrip() {
  const drag = useRef<((dx: number, dy: number) => void) | null>(null)
  const from = useRef({ x: 0, y: 0 })
  const end = () => {
    if (!drag.current) return
    drag.current = null
    hold(-1)
  }
  // What is being dragged can vanish mid-drag, such as the cameras when a round ends.
  useEffect(() => end, [])
  return (begin: (handle: HTMLElement) => (dx: number, dy: number) => void) => ({
    onPointerDown(e: PointerEvent) {
      // No text selection or drag-and-drop: macOS switches desktops when one nears the screen edge.
      e.preventDefault()
      e.stopPropagation()
      end()
      const el = e.currentTarget as HTMLElement
      el.setPointerCapture(e.pointerId)
      from.current = { x: e.clientX, y: e.clientY }
      drag.current = begin(el)
      hold(1)
    },
    onPointerMove: (e: PointerEvent) => drag.current?.(e.clientX - from.current.x, e.clientY - from.current.y),
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  })
}

/** Places a box by the share of the free space to its left and above, so it cannot leave the screen. */
export const placeAt = (x: number, y: number, from: 'top' | 'bottom') => ({
  left: `${x * 100}%`,
  [from]: `${y * 100}%`,
  translate: `${-x * 100}% ${(from === 'top' ? -y : y) * 100}%`,
})

/** A drag that moves a box placed with `placeAt`. */
export function moveBox(box: HTMLElement, x: number, y: number, from: 'top' | 'bottom', save: (x: number, y: number) => void) {
  const size = box.getBoundingClientRect()
  const freeX = Math.max(1, innerWidth - size.width)
  const freeY = Math.max(1, innerHeight - size.height)
  return (dx: number, dy: number) => save(clamp(x + dx / freeX, 0, 1), clamp(y + (from === 'top' ? dy : -dy) / freeY, 0, 1))
}
