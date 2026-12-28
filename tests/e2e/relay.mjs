// A minimal stand-in for a Nostr relay so tests do not depend on the public ones.
import { WebSocketServer } from 'ws'

const subs = new Map()
new WebSocketServer({ port: Number(process.argv[2]) || 7447 }).on('connection', (ws) => {
  ws.on('message', (raw) => {
    const [type, a, b] = JSON.parse(raw)
    if (type === 'REQ') {
      subs.set(ws, { id: a, topic: b['#x'][0] })
      ws.send(JSON.stringify(['EOSE', a]))
    } else if (type === 'EVENT') {
      for (const [peer, sub] of subs)
        if (a.tags.some(([k, v]) => k === 'x' && v === sub.topic)) peer.send(JSON.stringify(['EVENT', sub.id, a]))
      ws.send(JSON.stringify(['OK', a.id, true, '']))
    }
  })
  ws.on('close', () => subs.delete(ws))
})
