/**
 * Sends one file straight to another player over a short-lived WebRTC data channel. Only the offer
 * and answer pass through the room; the file itself does not.
 */

const PIECE = 16 * 1024
/** A half-minute camera clip is a few megabytes; far more than that is not one. */
export const MAX_FILE = 40 * 1024 * 1024
const GATHER_MS = 2500
const GIVE_UP_MS = 90_000

const gathered = (pc: RTCPeerConnection) =>
  new Promise<void>((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve()
    const timer = setTimeout(resolve, GATHER_MS)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      resolve()
    })
  })

/** The sending end. Hand the other end's answer to `accept`. */
export async function sendFile(ice: RTCIceServer[], file: Uint8Array, offer: (sdp: string) => void) {
  const pc = new RTCPeerConnection({ iceServers: ice })
  const channel = pc.createDataChannel('clip')
  channel.binaryType = 'arraybuffer'
  const timer = setTimeout(() => pc.close(), GIVE_UP_MS)
  const close = () => (clearTimeout(timer), pc.close())
  channel.onopen = async () => {
    channel.send(JSON.stringify({ size: file.byteLength }))
    channel.bufferedAmountLowThreshold = PIECE * 16
    for (let at = 0; at < file.byteLength && channel.readyState === 'open'; at += PIECE) {
      if (channel.bufferedAmount > PIECE * 64) await new Promise((r) => channel.addEventListener('bufferedamountlow', r, { once: true }))
      channel.send(file.slice(at, at + PIECE))
    }
  }
  // The other end says when it has it all; closing sooner could cut the end off.
  channel.onmessage = close
  await pc.setLocalDescription(await pc.createOffer())
  await gathered(pc)
  offer(pc.localDescription!.sdp)
  return { accept: (sdp: string) => pc.signalingState === 'have-local-offer' && void pc.setRemoteDescription({ type: 'answer', sdp }) }
}

/** The receiving end. */
export async function receiveFile(ice: RTCIceServer[], sdp: string, answer: (sdp: string) => void, done: (file: Uint8Array) => void) {
  const pc = new RTCPeerConnection({ iceServers: ice })
  setTimeout(() => pc.close(), GIVE_UP_MS)
  pc.ondatachannel = ({ channel }) => {
    channel.binaryType = 'arraybuffer'
    let file: Uint8Array | null = null
    let got = 0
    channel.onmessage = ({ data }) => {
      if (typeof data === 'string') {
        const { size } = JSON.parse(data)
        if (!file && Number.isInteger(size) && size > 0 && size <= MAX_FILE) file = new Uint8Array(size)
        else pc.close()
        return
      }
      if (!file || got + data.byteLength > file.byteLength) return pc.close()
      file.set(new Uint8Array(data), got)
      got += data.byteLength
      if (got < file.byteLength) return
      channel.send('ok')
      done(file)
      file = null
    }
  }
  await pc.setRemoteDescription({ type: 'offer', sdp })
  await pc.setLocalDescription(await pc.createAnswer())
  await gathered(pc)
  answer(pc.localDescription!.sdp)
}
