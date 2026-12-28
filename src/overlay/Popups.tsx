import type { ComponentChildren } from 'preact'
import { updateSettings, useApp } from '../app/controller'
import { clamp, useGrip } from '../app/grip'
import { LIMITS } from '../app/store'
import { useJustChanged } from '../app/useJustChanged'
import { dragSpot, type Rect, type Spot } from './layout'
import { usePlaced } from './usePlaced'

/**
 * Where the overlay's announcements go. With none to show, an unlocked overlay (`arranging`), or a
 * change in Settings, puts a sample there that can be dragged and resized.
 */
interface Props {
  arranging: boolean
  spot: Spot
  area: Rect
  move: (spot: Spot) => void
  /** Several cards stacked, which scroll rather than grow past this spot. */
  many?: boolean
  children: ComponentChildren
}

export function Popups({ arranging, spot, area, move, many, children }: Props) {
  const { popupScale } = useApp().settings
  const adjusting = useJustChanged(`${popupScale}`)
  const grip = useGrip()
  const placed = usePlaced<HTMLDivElement>(spot, area)
  const sample = !children && (arranging || adjusting)
  if (!children && !sample) return null
  // Stop short of the game's own cards along the bottom.
  const room = Math.max(180, Math.round(area.y + area.height * 0.76 - parseFloat(placed.style.top) - 50))

  const drag = grip((handle) => dragSpot(handle.closest('.splash') as HTMLElement, area, move))
  const resize = grip((handle) => {
    const width = handle.parentElement!.getBoundingClientRect().width
    return (dx) => updateSettings({ popupScale: clamp((popupScale * (width + dx * 2)) / width, LIMITS.popupScale[0], LIMITS.popupScale[1]) })
  })

  return (
    <div ref={placed.ref} class={`splash ${many ? 'many' : ''}`} style={{ ...placed.style, '--room': `${room}px` }}>
      {children}
      {sample && (
        <div class="other sample" style={{ zoom: popupScale }} data-hit {...drag}>
          <strong>Popups appear here</strong>
          <span>Drag to move, drag the corner to resize.</span>
          <div class="popup-resize" title="Drag to resize" {...resize} />
        </div>
      )}
    </div>
  )
}
