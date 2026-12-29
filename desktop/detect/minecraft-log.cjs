/**
 * Turns the chat that Minecraft: Java Edition writes to its own log into events, one line at a
 * time. Pure: no files, no timers.
 *
 * Lines look like "[13:25:23] [Render thread/INFO]: [System] [CHAT] Sam was slain by Zombie". The
 * game logs what its player is shown, so this works on any server, but only while the game is in
 * English. What players type is shown as "<Sam> ..." and is never mistaken for a system message.
 *
 * Returns a list of:
 *   { type: 'death', player, by? }     by: what the message blames, as written (a mob or a player)
 *   { type: 'place', player, nether }  from the Winecraft server add-on, just after a death
 *   { type: 'advancement', player, title, world }
 */
const CHAT = /\]: (?:\[System\] )?\[CHAT\] (.*)$/
const USER = /\]: Setting user: (\w{1,16})\s*$/
const ADVANCEMENT = /^(\w{1,16}) has (?:made the advancement|reached the goal|completed the challenge) \[(.+)\]$/
const ADDON = /^\[Winecraft\] (\w{1,16}) (died in the Nether|died outside the Nether)$/
/** How every death message in 26.4 starts, after the player's name. */
const DEATH =
  /^(\w{1,16}) ((?:blew up|burned to death|didn't want to live|died|discovered the floor|drowned|experienced kinetic energy|fell (?:from|off|out|too|while)|froze to death|hit the ground|left the confines|starved to death|suffocated in|tried to swim in lava|walked into|was (?:blown up|burned|burnt|doomed to fall|fireballed|frozen|impaled|killed|obliterated|poked|pricked|pummeled|roasted|shot|skewered|slain|smashed|speared|squashed|squished|struck|stung)|went (?:off with a bang|up in flames)|withered away)\b.*)$/
const FLOOR = /^.+ showed (\w{1,16}) that not just the floor is lava/
/** "by X", up to the weapon. Escaping or fighting someone is not being killed by them. */
const BY = /\bby (.+?)(?: (?:using|with) .+)?$/
/** Said instead of a death message full of long item names, with the plain one after it. */
const STRIPPED = /^Actually, the message was too long to deliver fully\. Sorry! Here's a stripped version: /
/** Which world is being joined, so that one server's achievements are not taken for another's. */
const JOINING = /\]: (?:Connecting to (\S+), (\d+)|Starting integrated minecraft server)/

function createParser() {
  let me = ''
  let world = ''
  let open = false

  function push(line) {
    const user = USER.exec(line)
    if (user) {
      me = user[1]
      open = true
      return []
    }
    if (/\]: Stopping!\s*$/.test(line)) open = false
    const joining = JOINING.exec(line)
    if (joining) world = joining[1] ? `${joining[1]}:${joining[2]}` : 'own'
    const chat = CHAT.exec(line)
    if (!chat) return []
    const text = chat[1].replace(/§./g, '').trim().replace(STRIPPED, '')
    let m
    if ((m = ADDON.exec(text))) return [{ type: 'place', player: m[1], nether: m[2] === 'died in the Nether' }]
    if ((m = ADVANCEMENT.exec(text))) return [{ type: 'advancement', player: m[1], title: m[2], world }]
    if ((m = DEATH.exec(text))) {
      const by = BY.exec(m[2])
      return [{ type: 'death', player: m[1], ...(by && { by: by[1] }) }]
    }
    if ((m = FLOOR.exec(text))) return [{ type: 'death', player: m[1] }]
    return []
  }

  return {
    push,
    /** The name this computer is playing as. */
    get me() {
      return me
    },
    /** The game has started and not said goodbye. */
    get open() {
      return open
    },
  }
}

module.exports = { createParser }
