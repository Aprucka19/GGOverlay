import { useRef } from 'preact/hooks'
import { designFor, place, spotAt, type Rect, type Spot } from './layout'

const PIECES = {
  videos: { label: '🎥 Drink videos appear here', width: 372, height: 180 },
  news: { label: '📣 Announcements appear here', width: 340, height: 100 },
  bar: { label: '🍺 Scores strip', width: 420, height: 52 },
}
export type Piece = keyof typeof PIECES

interface Props {
  game: string | undefined
  gameName: string
  area: Rect
  /** Set when this game stacks videos in a column. */
  column?: { width: number; height: number }
  spots: Partial<Record<Piece, Spot>>
  move: (piece: Piece, spot: Spot) => void
  reset: () => void
  done: () => void
}

/** Drag stand-ins to where videos and announcements should show; the game's own HUD is outlined. */
export function Arrange({ game, gameName, area, column, spots, move, reset, done }: Props) {
  const grabbed = useRef({ x: 0, y: 0 })
  const view = { width: innerWidth, height: innerHeight }
  return (
    <div class="arrange">
      {designFor(game)?.keepClear.map((z) => (
        <div class="zone" style={{ left: `${area.x + z.x * area.width}px`, top: `${area.y + z.y * area.height}px`, width: `${z.width * area.width}px`, height: `${z.height * area.height}px` }}>
          {z.label}
        </div>
      ))}
      {(Object.keys(spots) as Piece[]).map((id) => {
        const piece = id === 'videos' && column ? { ...PIECES.videos, ...column } : PIECES[id]
        const at = place(spots[id]!, area, piece, view)
        return (
          <div
            class="standin"
            data-piece={id}
            data-hit
            style={{ left: `${at.left}px`, top: `${at.top}px`, width: `${piece.width}px`, height: `${piece.height}px` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              grabbed.current = { x: e.clientX - at.left, y: e.clientY - at.top }
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) move(id, spotAt(e.clientX - grabbed.current.x, e.clientY - grabbed.current.y, area))
            }}
          >
            {piece.label}
          </div>
        )
      })}
      <div class="arrange-bar" data-hit role="toolbar" aria-label="Arrange overlay">
        <span>
          Arranging for <b>{gameName}</b>. Drag the dashed boxes{spots.bar ? '' : ', or the panel by its handle'}.
        </span>
        <button onClick={reset}>Reset</button>
        <button class="primary" onClick={done}>Done</button>
      </div>
    </div>
  )
}
