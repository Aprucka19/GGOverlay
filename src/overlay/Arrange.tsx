import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { anyDrag, onDragChange } from '../app/grip'
import { designFor, toolbarTop, type Rect } from './layout'

interface Props {
  game: string | undefined
  gameName: string
  area: Rect
  canUndo: boolean
  undo: () => void
  reset: () => void
  done: () => void
}

/** Arrange mode: the game's own HUD is outlined while the real boxes are dragged into place. */
export function Arrange({ game, gameName, area, canUndo, undo, reset, done }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState<number>()
  // The toolbar gets out of the way of whatever is dropped under it, or its handle could not be reached.
  const dodge = () => {
    // A frame later, once the other boxes have measured and placed themselves.
    requestAnimationFrame(() => {
      if (!bar.current || anyDrag()) return
      const pieces = [...document.querySelectorAll('[data-hit]')].filter((el) => el !== bar.current).map((el) => el.getBoundingClientRect())
      setTop(toolbarTop(bar.current.getBoundingClientRect(), pieces, innerHeight))
    })
  }
  useLayoutEffect(dodge)
  useLayoutEffect(() => onDragChange(dodge), [])

  return (
    <div class="arrange">
      {designFor(game)?.keepClear.map((z) => (
        <div key={z.label} class="zone" style={{ left: `${area.x + z.x * area.width}px`, top: `${area.y + z.y * area.height}px`, width: `${z.width * area.width}px`, height: `${z.height * area.height}px` }}>
          {z.label}
        </div>
      ))}
      <div ref={bar} class="arrange-bar" style={top === undefined ? undefined : { top: `${top}px` }} data-hit role="toolbar" aria-label="Arrange overlay">
        <span>
          Arranging for <b>{gameName}</b>. Drag anything; drag a corner to resize.
        </span>
        <button disabled={!canUndo} onClick={undo}>↶ Undo</button>
        <button onClick={reset}>Reset</button>
        <button class="primary" onClick={done}>Done</button>
      </div>
    </div>
  )
}
