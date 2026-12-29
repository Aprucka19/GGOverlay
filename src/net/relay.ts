import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'

/**
 * Transport over public Nostr relays. Every device only makes outbound secure WebSockets, so no
 * port forwarding is needed. Messages go to all relays at once; any one of them working is enough.
 * Kind 25050 is in Nostr's ephemeral range: relays pass it on and do not store it.
 */
const KIND = 25050
const QUIET_MS = 45_000

export const DEFAULT_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://offchain.pub',
  'wss://nostr.mom',
  'wss://relay.snort.social',
]

export interface Transport {
  send(data: string): void
  close(): void
}

export function connectRelays(
  urls: string[],
  topic: string,
  onData: (data: string) => void,
  onStatus: (connected: number, total: number) => void,
): Transport {
  const secret = generateSecretKey()
  const sockets = new Map<string, WebSocket>()
  const retries = new Map<string, ReturnType<typeof setTimeout>>()
  const attempts = new Map<string, number>()
  const seen = new Set<string>()
  const heard = new Map<string, number>()
  // Messages sent before any relay is open wait here.
  let backlog: string[] = []
  let closed = false
  const drop = new Map<string, () => void>()

  const open = () => [...sockets.values()].filter((s) => s.readyState === WebSocket.OPEN)
  const report = () => !closed && onStatus(open().length, urls.length)

  function connect(url: string) {
    if (closed) return
    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      return
    }
    sockets.set(url, ws)
    ws.onopen = () => {
      heard.set(url, Date.now())
      attempts.set(url, 0)
      ws.send(JSON.stringify(['REQ', 'gg', { kinds: [KIND], '#x': [topic], limit: 0 }]))
      for (const frame of backlog) ws.send(frame)
      backlog = []
      report()
    }
    ws.onmessage = (msg) => {
      heard.set(url, Date.now())
      try {
        const frame = JSON.parse(String(msg.data))
        if (frame[0] !== 'EVENT') return
        const { id, content } = frame[2]
        if (seen.has(id)) return
        seen.add(id)
        if (seen.size > 2000) seen.delete(seen.values().next().value!)
        onData(content)
      } catch {
        /* relays send other frames we do not care about */
      }
    }
    const gone = () => {
      if (closed || sockets.get(url) !== ws) return
      sockets.delete(url)
      report()
      const n = (attempts.get(url) ?? 0) + 1
      attempts.set(url, n)
      retries.set(url, setTimeout(() => connect(url), Math.min(30_000, 1000 * 2 ** n)))
    }
    ws.onclose = gone
    ws.onerror = () => ws.close()
    drop.set(url, () => {
      ws.close()
      gone()
    })
  }

  // Every message we send is answered, and we send one every few seconds. A connection that has gone
  // quiet is dead, as after the computer slept, even if it still calls itself open.
  const watch = setInterval(() => {
    for (const [url, ws] of sockets) if (ws.readyState === WebSocket.OPEN && Date.now() - (heard.get(url) ?? 0) > QUIET_MS) drop.get(url)!()
  }, 5000)

  urls.forEach(connect)
  report()

  return {
    send(data) {
      const event = finalizeEvent(
        { kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['x', topic]], content: data },
        secret,
      )
      const frame = JSON.stringify(['EVENT', event])
      const live = open()
      if (live.length) live.forEach((s) => s.send(frame))
      else backlog = [...backlog, frame].slice(-20)
    },
    close() {
      closed = true
      clearInterval(watch)
      retries.forEach(clearTimeout)
      sockets.forEach((s) => s.close())
    },
  }
}
