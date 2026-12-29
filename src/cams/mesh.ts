/**
 * A small WebRTC mesh: every watching device connects to every other one (four friends is six
 * links). Connections stay up, but video only travels while `setTrack` has been given a camera.
 * ICE candidates are gathered before sending, so each link costs one offer and one answer.
 */

export type Signal = { from: string } & (
  | { k: 'here'; player: string; live: boolean; reply?: boolean }
  | { k: 'offer' | 'answer'; player: string; live: boolean; to: string; sdp: string }
  | { k: 'live'; live: boolean }
  | { k: 'bye' }
)

export interface MeshOptions {
  /** My player id. */
  player: string
  send(signal: Signal): void
  /** Only players in the game get a connection. */
  allowed(player: string): boolean
  onChange(): void
  ice: RTCIceServer[]
}

export interface Peer {
  player: string
  /** Their camera is on. */
  live: boolean
  stream: MediaStream | null
  connected: boolean
}

interface Link extends Peer {
  pc: RTCPeerConnection
  sender: RTCRtpSender | null
  since: number
}

const ANNOUNCE_MS = 4000
const GATHER_MS = 2500
const ANSWER_MS = 15_000
export const MAX_BITRATE = 200_000
/** In a meeting, where the pictures are larger. */
export const MEETING_BITRATE = 600_000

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

export function createMesh(opts: MeshOptions) {
  const me = crypto.randomUUID()
  const links = new Map<string, Link>()
  let track: MediaStreamTrack | null = null
  let bitrate = MAX_BITRATE
  let closed = false

  const post = (signal: Signal) => !closed && opts.send(signal)
  const hello = (reply?: boolean) => post({ from: me, k: 'here', player: opts.player, live: !!track, reply })
  const welcome = (player: string) => player !== opts.player && opts.allowed(player)

  function drop(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    link.pc.close()
    opts.onChange()
  }

  async function attach(link: Link) {
    if (!link.sender) return
    await link.sender.replaceTrack(track)
    if (!track) return
    const params = link.sender.getParameters()
    if (!params.encodings?.length) return
    params.encodings[0].maxBitrate = bitrate
    await link.sender.setParameters(params).catch(() => {})
  }

  function open(id: string, player: string, live: boolean) {
    const pc = new RTCPeerConnection({ iceServers: opts.ice })
    const link: Link = { pc, player, live, stream: null, connected: false, sender: null, since: Date.now() }
    links.set(id, link)
    pc.ontrack = (e) => {
      link.stream = new MediaStream([e.track])
      opts.onChange()
    }
    pc.onconnectionstatechange = () => {
      link.connected = pc.connectionState === 'connected'
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(id)
      else opts.onChange()
    }
    return link
  }

  async function offer(id: string, player: string, live: boolean) {
    const link = open(id, player, live)
    link.sender = link.pc.addTransceiver('video', { direction: 'sendrecv' }).sender
    await attach(link)
    await link.pc.setLocalDescription(await link.pc.createOffer())
    await gathered(link.pc)
    if (links.get(id) === link) post({ from: me, k: 'offer', to: id, player: opts.player, live: !!track, sdp: link.pc.localDescription!.sdp })
  }

  async function answer(id: string, player: string, live: boolean, sdp: string) {
    drop(id)
    const link = open(id, player, live)
    await link.pc.setRemoteDescription({ type: 'offer', sdp })
    const transceiver = link.pc.getTransceivers()[0]
    if (!transceiver) return drop(id)
    transceiver.direction = 'sendrecv'
    link.sender = transceiver.sender
    await attach(link)
    await link.pc.setLocalDescription(await link.pc.createAnswer())
    await gathered(link.pc)
    if (links.get(id) === link) post({ from: me, k: 'answer', to: id, player: opts.player, live: !!track, sdp: link.pc.localDescription!.sdp })
  }

  async function handle(s: Signal) {
    if (closed || !s || typeof s.from !== 'string' || s.from === me) return
    const link = links.get(s.from)
    if (s.k === 'bye') return drop(s.from)
    if (s.k === 'live') {
      if (link) link.live = s.live
      return opts.onChange()
    }
    if (!welcome(s.player)) return
    if (s.k === 'here') {
      if (link) link.live = s.live
      // The smaller id calls; the larger one just makes sure it has been noticed.
      else if (me < s.from) await offer(s.from, s.player, s.live)
      else if (!s.reply) hello(true)
      opts.onChange()
    } else if (s.to !== me) return
    else if (s.k === 'offer') await answer(s.from, s.player, s.live, s.sdp)
    else if (link && link.pc.signalingState === 'have-local-offer') {
      link.live = s.live
      await link.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp })
      opts.onChange()
    }
  }

  hello()
  const timer = setInterval(() => {
    for (const [id, link] of links) {
      if (!welcome(link.player) || (!link.connected && Date.now() - link.since > ANSWER_MS)) drop(id)
    }
    hello()
  }, ANNOUNCE_MS)

  return {
    handle: (signal: unknown) => handle(signal as Signal).catch((e) => console.warn('camera link', e)),
    /** Start sending this camera, or stop with null. */
    setBitrate(next: number) {
      if (next === bitrate) return
      bitrate = next
      for (const link of links.values()) void attach(link)
    },
    setTrack(next: MediaStreamTrack | null) {
      if (next === track) return
      track = next
      links.forEach((link) => void attach(link).catch((e) => console.warn('camera link', e)))
      post({ from: me, k: 'live', live: !!track })
    },
    /** One entry per other player, preferring a device whose camera is on, then one still connected: an app
     *  that restarted leaves its old link behind for a while. */
    peers(): Map<string, Peer> {
      const out = new Map<string, Peer>()
      const rank = (p?: Peer) => (p ? 1 + (p.live ? 2 : 0) + (p.connected ? 1 : 0) : 0)
      for (const link of links.values()) if (rank(link) >= rank(out.get(link.player))) out.set(link.player, link)
      return out
    },
    close() {
      post({ from: me, k: 'bye' })
      closed = true
      clearInterval(timer)
      links.forEach((l) => l.pc.close())
      links.clear()
    },
  }
}

export type Mesh = ReturnType<typeof createMesh>
