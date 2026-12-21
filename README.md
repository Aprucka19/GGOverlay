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

- **Windows:** open the latest [CI run](https://github.com/Aprucka19/GGOverlay/actions/workflows/ci.yml),
  download the `GGOverlay-Windows` artifact and run the Setup (or Portable) `.exe`.
  It is not code-signed, so SmartScreen asks: *More info → Run anyway*.
- **macOS:** `npm install && npm run dist:mac`, then open the `.dmg` in `release/` and drag GGOverlay to Applications.
  In the hotkeys below, use `⌘` in place of `Ctrl`.
- **Phone or browser:** <https://aprucka19.github.io/GGOverlay/> (once GitHub Pages is enabled for this repository).

## In-game overlay (desktop app)

**Wiggle the mouse over the panel** to wake it: click a rule, then a player, or undo a recent call.
Only the panel and popups catch clicks, so everything else still reaches the game, and it goes back to
sleep when you move away. Games that lock the cursor need the keys.

| Keys | What it does |
| --- | --- |
| `Ctrl+Shift+K` | Quick rules: a number for the rule, a number for the player |
| `Ctrl+Shift+G` | Unlock to click, and drag the panel by its header |
| `Ctrl+Shift+H` | Hide or show |

Asleep, the overlay lets every click through to the game. Use **borderless or windowed** mode:
exclusive fullscreen covers every overlay of this kind.

## Rulesets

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
