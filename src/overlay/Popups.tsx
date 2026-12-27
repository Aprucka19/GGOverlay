import type { ComponentChildren } from 'preact'
import { updateSettings, useApp } from '../app/controller'
import { clamp, moveBox, placeAt, useGrip } from '../app/grip'
import { LIMITS } from '../app/store'
import { useJustChanged } from '../app/useJustChanged'

/**
 * Where the overlay's announcements go. With none to show, an unlocked overlay (`arranging`), or a
 * change in Settings, puts a sample there that can be dragged and resized.
 */
export function Popups({ arranging, children }: { arranging: boolean; children: ComponentChildren[] }) {
  const { popupScale, popupX, popupY } = useApp().settings
  const adjusting = useJustChanged(`${popupScale} ${popupX} ${popupY}`)
  const grip = useGrip()
  const sample = !children.length && (arranging || adjusting)
  if (!children.length && !sample) return null

  const move = grip((handle) =>
    moveBox(handle.closest('.splash') as HTMLElement, popupX, popupY, 'top', (popupX, popupY) => updateSettings({ popupX, popupY })),
  )
  const resize = grip((handle) => {
    const width = handle.parentElement!.getBoundingClientRect().width
    return (dx) => updateSettings({ popupScale: clamp((popupScale * (width + dx * 2)) / width, LIMITS.popupScale[0], LIMITS.popupScale[1]) })
  })

  return (
    <div class="splash" style={placeAt(popupX, popupY, 'top')}>
      {children}
      {sample && (
        <div class="other sample" style={{ zoom: popupScale }} data-hit {...move}>
          <strong>Popups appear here</strong>
          <span>Drag to move, drag the corner to resize.</span>
          <div class="popup-resize" title="Drag to resize" {...resize} />
        </div>
      )}
    </div>
  )
}
