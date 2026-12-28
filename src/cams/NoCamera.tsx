import { useApp } from '../app/controller'
import { chooseCameras } from './camera'

/** Stands in for a picture. In my own tile, while cameras are off, it offers to turn mine on. */
export function NoCamera({ mine, icon }: { mine: boolean; icon: string }) {
  const { settings } = useApp()
  return (
    <div class="nocam">
      <i aria-hidden="true">{icon}</i>
      {mine && settings.cameras === 'off' && (
        <button class="camera-on" data-direct aria-label="Show my camera" title="Show my camera" onClick={() => void chooseCameras('share')}>📷<b> Show my camera</b></button>
      )}
    </div>
  )
}
