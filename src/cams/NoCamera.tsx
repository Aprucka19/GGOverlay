import { useApp } from '../app/controller'
import type { Player } from '../core/types'
import { chooseCameras } from './camera'
import type { Peer } from './mesh'

/** Why there is no picture of someone else, as far as this computer can tell. */
function why(player: Player, peer: Peer | undefined) {
  if (player.camera === 'off') return 'Cameras off'
  if (player.camera === 'watch') return 'Only watching'
  if (player.camera === 'share') return peer?.connected ? 'Camera starting…' : 'Connecting video…'
  return ''
}

/** Stands in for a picture. While my cameras are off it offers to turn them on; otherwise it says what is missing. */
export function NoCamera({ player, peer, icon }: { player: Player; peer?: Peer; icon: string }) {
  const { settings, meId } = useApp()
  const mine = player.id === meId
  const label = mine ? 'Show my camera' : 'Turn on video'
  const note = mine ? '' : why(player, peer)
  return (
    <div class="nocam">
      <i aria-hidden="true">{icon}</i>
      {settings.cameras === 'off' && (mine || player.camera === 'share') ? (
        <button class="camera-on" data-direct aria-label={label} title={label} onClick={() => void chooseCameras(mine ? 'share' : 'watch')}>📷<b> {label}</b></button>
      ) : (
        note && <em>{note}</em>
      )}
    </div>
  )
}
