// Copies a Discord server's soundboard into src/sounds/pack so it is built into the app.
//   DISCORD_BOT_TOKEN=... node scripts/import-discord-sounds.mjs [server id]
// The token must belong to a bot that is in the server. It is only sent to discord.com.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'

const token = process.env.DISCORD_BOT_TOKEN
if (!token) throw new Error('Set DISCORD_BOT_TOKEN first (see README, "Soundboard").')

async function api(path) {
  const res = await fetch(`https://discord.com/api/v10${path}`, { headers: { Authorization: `Bot ${token}` } })
  if (!res.ok) throw new Error(`Discord said ${res.status} for ${path}`)
  return res.json()
}

let guild = process.argv[2]
if (!guild) {
  const guilds = await api('/users/@me/guilds')
  if (guilds.length !== 1) throw new Error(`Pass a server id: ${guilds.map((g) => `${g.id} (${g.name})`).join(', ') || 'the bot is in no server'}`)
  guild = guilds[0].id
}

const { items } = await api(`/guilds/${guild}/soundboard-sounds`)
const dir = new URL('../src/sounds/pack/', import.meta.url)
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })

const pack = []
for (const sound of items) {
  if (!/^\d+$/.test(sound.sound_id)) continue
  const res = await fetch(`https://cdn.discordapp.com/soundboard-sounds/${sound.sound_id}`)
  if (!res.ok) {
    console.warn(`skipped ${sound.name}: ${res.status}`)
    continue
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > 512 * 1024) continue
  const file = `${sound.sound_id}.${res.headers.get('content-type')?.includes('ogg') ? 'ogg' : 'mp3'}`
  writeFileSync(new URL(file, dir), bytes)
  // Custom server emoji have no text form, so those get a speaker.
  pack.push({ file, name: sound.name, emoji: sound.emoji_name && !/^\w+$/.test(sound.emoji_name) ? sound.emoji_name : '🔊' })
}
writeFileSync(new URL('pack.json', dir), JSON.stringify(pack, null, 2) + '\n')
console.log(`Imported ${pack.length} sounds. Rebuild the app to include them.`)
