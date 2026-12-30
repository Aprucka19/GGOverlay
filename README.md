# GGOverlay — Groggy Gaming Overlay

A drinking-game companion for playing games with friends over voice chat. Someone dies, clutches or
team-kills; anyone taps the rule; everyone's screen says who drinks. It keeps score.

It runs as a web page on phones and computers, and as a desktop app that adds an overlay on top of your game.
**No port forwarding, accounts or server to run.**

## Play

1. Enter your name, pick a ruleset, press **Host game**.
2. Send friends the invite link or the 8-letter room code.
3. Tap what happened, then who it happened to. Mistakes have an **Undo**.

Also: drinking-strength handicaps, "finish my drink", timed or per-match pace catch-up, and
"use my phone as a remote" (in the Invite panel) so you never have to leave your game.

## Get it

- **All installers in one zip** (Windows, Mac, Linux, with instructions): `npm run installers` saves it to
  your Downloads folder, or download `GGOverlay-All-Platforms` from the latest
  [CI run](https://github.com/Aprucka19/GGOverlay/actions/workflows/ci.yml). In the hotkeys below, Mac uses `⌘` for `Ctrl`.
- **Releasing an update:** `npm run release` (or `npm run release minor`) bumps the version and pushes a tag;
  GitHub builds and publishes it. Windows (Setup) and Linux install updates by themselves, Macs show an
  "Update and reopen" button (both return to the open room and overlay), and the portable .exe links to the download. Releases are public and carry no audio:
  the app downloads the clips listed in `src/sounds/discord.json` from Discord the first time it runs.
- **With your sound pack built in:** `npm run bundle` builds every installer on a Mac and zips them into Downloads.
- **Phone or browser:** <https://aprucka19.github.io/GGOverlay/> (once GitHub Pages is enabled for this repository).

## In-game overlay (desktop app)

**Wiggle the mouse over the panel** to wake it: click a rule then a player (or the player first), or undo a recent call. Every call is announced on everyone's screen.
Only the panel and popups catch clicks, so everything else still reaches the game, and it goes back to
sleep when you move away. Awake, drag the panel or the drink cameras to move them, drag a corner to
resize, or press **✥ Arrange** to place everything, with undo and reset. Games that lock the cursor
need the keys.

| Keys | What it does |
| --- | --- |
| `Ctrl+Shift+K` | Quick rules: a number for the rule, then the player (or Shift+number to pick the player first) |
| `Ctrl+Shift+G` | Unlock to click |
| `Ctrl+Shift+H` | Hide or show |
| `Ctrl+Shift+D` | Done drinking |

Asleep, the overlay lets every click through to the game. Use **borderless or windowed** mode:
exclusive fullscreen covers every overlay of this kind.

## Soundboard

**🔊 Sounds** (or the speaker button on an awake overlay) plays a clip for everyone in the lobby. Add your own
mp3, ogg or wav files up to 8 seconds and 512 KB; friends receive a clip the first time it is played.

To build a Discord server's soundboard into the app: create a bot at
<https://discord.com/developers/applications>, invite it to the server, then run
`DISCORD_BOT_TOKEN=… node scripts/import-discord-sounds.mjs` and rebuild. The imported clips in
`src/sounds/pack/` are git-ignored, so they are not published with the source.

## Drink cameras and Spotify

Pick **Drink cameras** in ⚙️ Settings to see whoever owes a drink until they press **Done**; it is off
by default. 🎵 on the overlay shares or joins a Spotify Jam, and on a Mac also controls your Spotify app. Details, limits and what is untested:
[docs/spotify-and-video.md](docs/spotify-and-video.md).

## Clips

Save the last 30 seconds with friends' voices and, if they agree, their cameras. Nothing else to
install: [docs/clips.md](docs/clips.md).

## Rulesets

Rulesets are **manual** (any game; someone taps the rule) or **automatic** (⚡, for games the app can
watch; currently Slay the Spire 2, Minecraft: Java Edition and WE'RE ALL IN!). You can make and adjust either kind. Support for another game
comes with a new release. See [automatic triggering](docs/auto-triggers.md).

- **Get it right:** [docs/making-rules.md](docs/making-rules.md) lists the situations every rule should be checked against.
- **Make** one in the app (Rulesets → New).
- **Make with AI:** Rulesets → Make with AI gives you a prompt for any chatbot. Design the rules together,
  then paste its final answer back (or save it as a `.json` file and import that).
- **Share** it as a link or QR code. The link holds the whole ruleset.
- **Import** a link, a GitHub or gist address, a file (drag and drop; 1.x files work) or pasted JSON.
- **Follow** any GitHub repository with a `rulesets/index.json`.
- **Publish** to the community library: the app opens a pre-filled issue. It is checked automatically and
  appears once a maintainer adds the `accept-ruleset` label.

## How connecting works

Each device opens outbound secure WebSockets to several public [Nostr](https://nostr.com) relays and passes
messages through them, so it works behind any router that allows web browsing. Messages are end-to-end
encrypted with a key derived from the room code; relays see only ciphertext and a random-looking room id,
and the message type used is one they do not store. Treat the room code as the password: anyone who has it can join.

The host's device holds the scores. If it drops, anyone can **Take over as host**; the host can also
close and later **Resume**. Keep a phone host's screen on.

## Develop

```bash
npm install
npm run dev        # web app
npm run desktop    # desktop app
npm test           # game rules and sync
npm run test:e2e   # real browsers and the desktop app
npm run dist:win   # Windows installer
```

| Folder | Contents |
| --- | --- |
| `src/core` | Game rules, ruleset format, share links |
| `src/net` | Encryption, relay transport, host/guest sync |
| `src/app`, `src/overlay` | The interface (Preact) |
| `desktop` | Electron shell: overlay window, hotkeys, tray |
| `rulesets` | Built-in and community rulesets |

The original WPF app (1.0.x) is in the git history and release tags.

Font: [Rajdhani](https://fonts.google.com/specimen/Rajdhani), SIL Open Font License.
