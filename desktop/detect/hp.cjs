/**
 * "Lost N or more HP in one enemy turn". HP is sampled while a fight is on; the last sample
 * before the first enemy move is compared with one taken once the moves stop. Game-independent:
 * give it any `read()` that resolves to the current HP or null.
 */
function createHitWatcher({ read: look, threshold = 20, everyMs = 1000, settleMs = 2500, againMs = 400, onHit }) {
  // A failed look is no reading; it must not stop the ones after it.
  const read = async () => {
    try {
      return await look()
    } catch {
      return null
    }
  }
  let closed = false
  let last = null
  let settling = null
  let sampling = null
  let busy = false
  const stop = () => {
    clearInterval(sampling)
    sampling = null
  }
  return {
    start() {
      stop()
      last = null
      sampling = setInterval(async () => {
        if (busy || settling) return
        busy = true
        const hp = await read()
        busy = false
        // A reading that finishes after the enemy started would hide the hit.
        if (hp !== null && !settling) last = hp
      }, everyMs)
    },
    enemyMove() {
      const before = settling ? settling.before : last
      clearTimeout(settling?.timer)
      settling = { before }
      settling.timer = setTimeout(async () => {
        let now = await read()
        // One misread digit looks like a big hit, so a big hit has to be read twice.
        if (before !== null && now !== null && before - now >= threshold) {
          await new Promise((done) => setTimeout(done, againMs))
          const again = await read()
          now = again === null ? null : Math.max(now, again)
        }
        settling = null
        if (closed) return
        if (before !== null && now !== null && before - now >= threshold) onHit({ lost: before - now })
        if (now !== null) last = now
      }, settleMs)
    },
    stop,
    close() {
      closed = true
      clearTimeout(settling?.timer)
      stop()
    },
  }
}

/** Picks "current/max" HP out of the text recognised in a game's HUD. */
function parseHp(text) {
  for (const m of String(text).matchAll(/(\d{1,3})\s*\/\s*(\d{1,3})/g)) {
    const [hp, max] = [+m[1], +m[2]]
    if (max >= 10 && hp <= max) return hp
  }
  return null
}

module.exports = { createHitWatcher, parseHp }
