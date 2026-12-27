import { useRef } from 'preact/hooks'

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * Pointer handlers for drag handles. `begin` gets the handle, captures the starting values and
 * returns what a movement does. `onChange` hears when a drag starts or ends.
 */
export function useGrip(onChange?: () => void) {
  const drag = useRef<((dx: number, dy: number) => void) | null>(null)
  const from = useRef({ x: 0, y: 0 })
  const end = () => {
    drag.current = null
    onChange?.()
  }
  return {
    dragging: () => !!drag.current,
    grip: (begin: (handle: HTMLElement) => (dx: number, dy: number) => void) => ({
      onPointerDown(e: PointerEvent) {
        // No text selection or drag-and-drop: macOS switches desktops when one nears the screen edge.
        e.preventDefault()
        const el = e.currentTarget as HTMLElement
        el.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, y: e.clientY }
        drag.current = begin(el)
        onChange?.()
      },
      onPointerMove: (e: PointerEvent) => drag.current?.(e.clientX - from.current.x, e.clientY - from.current.y),
      onPointerUp: end,
      onPointerCancel: end,
    }),
  }
}
