import { designFor, type Rect } from './layout'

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
  return (
    <div class="arrange">
      {designFor(game)?.keepClear.map((z) => (
        <div key={z.label} class="zone" style={{ left: `${area.x + z.x * area.width}px`, top: `${area.y + z.y * area.height}px`, width: `${z.width * area.width}px`, height: `${z.height * area.height}px` }}>
          {z.label}
        </div>
      ))}
      <div class="arrange-bar" data-hit role="toolbar" aria-label="Arrange overlay">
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
