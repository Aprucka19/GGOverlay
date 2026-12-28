import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { place, type Rect, type Spot } from './layout'

/** Positions a box at a spot, measuring it so that it stays inside the window. */
export function usePlaced<T extends HTMLElement>(spot: Spot, area: Rect) {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (box && (Math.abs(box.width - size.width) > 1 || Math.abs(box.height - size.height) > 1)) setSize({ width: box.width, height: box.height })
  })
  const { left, top } = place(spot, area, size, { width: innerWidth, height: innerHeight })
  return { ref, style: { left: `${left}px`, top: `${top}px`, translate: '-50% 0' } }
}
