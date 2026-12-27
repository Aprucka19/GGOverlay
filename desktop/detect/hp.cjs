/**
 * "Lost N or more HP in one enemy turn", from HP readings at the turn boundaries the game log
 * announces. Game-independent: give it any `read()` that resolves to the current HP or null.
 */
function createHitWatcher({ read, threshold = 20, settleMs = 700, onHit, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let before = null
  return {
    async enemyTurn(at) {
      const reading = read()
      before = { at, hp: reading }
    },
    async playerTurn(at) {
      const start = before
      before = null
      if (!start || start.at !== at) return
      // The number on screen counts down after the hit lands.
      await wait(settleMs)
      const [was, now] = await Promise.all([start.hp, read()])
      if (was !== null && now !== null && was - now >= threshold) onHit({ at, lost: was - now })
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
