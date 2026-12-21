/**
 * Decides, from the cursor position alone, when the overlay wakes and sleeps. A locked overlay
 * lets clicks through, so it cannot see the mouse; the main process polls it and asks this.
 */
const TUNING = {
  stroke: 28, // px travelled one way before turning back counts
  reversals: 3, // turns needed: left, right, left, right
  window: 900, // ms in which they must happen
  leaveAfter: 1200, // ms away from the overlay before it sleeps
  idleAfter: 8000, // ms without moving the mouse before it sleeps
  near: 60, // px around the overlay that still counts as "there"
}

const inside = (p, rects, pad) =>
  rects.some((r) => p.x >= r.x - pad && p.x <= r.x + r.width + pad && p.y >= r.y - pad && p.y <= r.y + r.height + pad)

/** Watches one axis for quick back-and-forth movement. */
function axis() {
  let dir = 0
  let extreme = null
  let turns = []
  return {
    reset() {
      dir = 0
      extreme = null
      turns = []
    },
    add(v, now) {
      if (extreme === null) extreme = v
      const delta = v - extreme
      if (dir === 0) {
        if (Math.abs(delta) >= TUNING.stroke) {
          dir = Math.sign(delta)
          extreme = v
        }
      } else if (Math.sign(delta) === dir) extreme = v
      else if (Math.abs(delta) >= TUNING.stroke) {
        dir = -dir
        extreme = v
        turns.push(now)
      }
      turns = turns.filter((t) => now - t <= TUNING.window)
      return turns.length >= TUNING.reversals
    },
  }
}

function createSummoner() {
  const x = axis()
  const y = axis()
  let awake = false
  let last = null
  let movedAt = 0
  let awaySince = null

  const sleep = () => {
    awake = false
    x.reset()
    y.reset()
  }

  return {
    sleep,
    /** Returns whether it is awake, and whether the overlay should take clicks right now. */
    step(point, now, rects) {
      if (!last || point.x !== last.x || point.y !== last.y) movedAt = now
      last = point
      if (!awake) {
        if (!inside(point, rects, 24)) {
          x.reset()
          y.reset()
          return { awake: false, accept: false }
        }
        const shaken = [x.add(point.x, now), y.add(point.y, now)].some(Boolean)
        if (!shaken) return { awake: false, accept: false }
        awake = true
        awaySince = null
        movedAt = now
      }
      if (inside(point, rects, TUNING.near)) awaySince = null
      else awaySince ??= now
      if ((awaySince !== null && now - awaySince >= TUNING.leaveAfter) || now - movedAt >= TUNING.idleAfter) {
        sleep()
        return { awake: false, accept: false }
      }
      // Only the overlay's own boxes take clicks; everywhere else they reach the game.
      return { awake: true, accept: inside(point, rects, 6) }
    },
  }
}

module.exports = { createSummoner, TUNING }
