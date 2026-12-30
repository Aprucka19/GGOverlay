# Spotify panel and drink cameras

Researched and prototyped 27 December 2026. Web facts were read through a summarising fetch tool;
check the linked page before relying on exact wording.

## Short answers

| Question | Answer |
| --- | --- |
| Spotify song info, pause, skip, seek, volume in the overlay | **Yes, built for macOS** by controlling the Spotify app on the same computer. No account, key or setup. |
| Spotify Jam from our app | **Share and join, yes** (all platforms). **Creating a Jam, no**: no public way. Start it in Spotify and share its link. |
| Same on Windows | Possible except volume needs a second mechanism. **Not built** (nothing to test it on here). |
| Show friends' **Discord** video in the overlay | **No permitted route.** |
| Cameras of whoever is drinking, with "Done" | **Yes, built** with the app's own WebRTC cameras, signalled over the existing relays. |

## 1. Spotify

### Recommended: control the local app

The 🎵 button is on every overlay; on Windows and Linux its box holds only the Jam. On a Mac each
player's overlay also talks to the Spotify app on their own computer, and 🎵 opens a box beside the panel (where the soundboard opens): cover, title, artist, album,
position, previous, −15 s, play/pause, +15 s, next, and Spotify's own volume.

| | macOS (built) | Windows (not built) |
| --- | --- | --- |
| How | AppleScript (`desktop/spotify.cjs`) | [System Media Transport Controls](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession), callable from PowerShell without a native module |
| Info, play/pause, next, previous | Yes | Yes |
| Seek | Yes | Offered, but [reported to silently do nothing](https://github.com/MicrosoftDocs/winrt-api/issues/1725) in some cases |
| Volume | Yes, Spotify's slider | Not offered. Would use the Windows mixer level for `Spotify.exe` (Core Audio) |
| User setup | Click **OK** when macOS asks to let GGOverlay control Spotify | None expected |

Linux has MPRIS, which covers the same controls unevenly; not built.

### Not recommended: the Spotify Web API

| Point | Current rule |
| --- | --- |
| **Games** | The [Developer Policy](https://developer.spotify.com/policy) says "Do not create a game". A drinking game is very likely covered. This alone rules it out. |
| Users per app | [Personal tier](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) (formerly "development mode"): the owner plus 5 added users. The owner needs Premium. |
| More users | Business tier: registered business and review. |
| Premium | Needed for playback control. |
| Sign-in | Authorization Code with PKCE needs no secret; redirect to `http://127.0.0.1:port` (not `localhost`). |
| Staying signed in | Refresh tokens [expire 6 months](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration) after sign-in. |
| Volume | Only on devices reporting `supports_volume`; restricted devices accept nothing. Phones often refuse. |
| Endpoints | The February 2026 cuts did not remove any player endpoint. |

It would add phone and speaker control, at the price of a developer app, a sign-in per person and
the policy problem. No developer app or account was created.

### Listen along in Discord

Discord does not stream the music: it makes each listener's own Spotify play what the host plays
([Spotify's article](https://support.spotify.com/us/article/discord-and-spotify/); it needs Premium).
So each player's panel should show their own app playing the host's track. **That is an inference
and was not tested.** Unofficial reports say:

- a listener who pauses or changes track drops out and has to rejoin;
- when the host pauses or skips, listeners follow;
- nothing found about a listener seeking. Treat it as likely to break sync until tried.

The panel says so under the controls. Volume is always safe.

Our buttons do nothing different during a listen along: they send the same AppleScript to the same
local app, and GGOverlay has no connection to Discord. That is from the code; **no listen along was
run**. Spotify's article also says listen
along is unavailable while you are in a voice channel, and some desktop users
[report it broken](https://community.spotify.com/forum/en/discussion/7561370/listen-along-feature-on-discord-not-working-with-the-spotify-app),
so it is worth confirming how your group does it today.

**To check with the group (two minutes):** one hosts, one listens along with the panel open. Does the
listener's panel show the host's track? Then try volume, +15 s and pause, and see which drop them out.

### Spotify Jam (built)

**Using it.** The host starts a Jam in Spotify, chooses **Invite → Share link**, then in GGOverlay
presses **🎵 Jam → Share the Jam link I copied** (or pastes it; browsers only paste). Anyone in the
room can share. Everyone is told, and sees **Join Jam** on the game screen and in the overlay's 🎵
box, with **Copy link** and **Stop sharing**. The shared link goes when the room ends. Stopping
sharing does not end the Jam itself.

**Premium.** Needed to start a Jam and to join one remotely; free accounts can only join in person
([Spotify's article](https://support.spotify.com/us/article/jam/)).

**What is not possible.** No public API creates, reads, joins or leaves a Jam (none found), and the
desktop app's scripting dictionary has nothing for it. The desktop client uses a private
`social-connect` API, which the developer terms put off limits; not used.

**What Join does.** It opens the link in the browser, which offers to open Spotify. Spotify's
desktop app can join from there, but
[users report](https://community.spotify.com/t5/Desktop-Windows/Jam-Won-t-Open-To-Desktop-App/td-p/6047122)
it sometimes opens with no prompt. Fallback: join on a phone, then move playback to the computer with
Spotify Connect.

**Safety.** Only `https://spotify.link/<code>` and `https://open.spotify.com/socialsession/<token>`
are accepted, with the query removed. Checked when shared, when a snapshot arrives and again in the
desktop main process (`src/core/jam.ts`, `desktop/spotify.cjs`; a test holds the two together).

**Not verified** (needs two real Premium accounts):

- the link formats: they come from third parties, not from Spotify's documentation. If **Share**
  refuses a real invite link, that is the first place to look;
- that Join gets a desktop listener into the Jam, on macOS or Windows;
- that a remote guest's panel shows the Jam's track, and what pause, skip and seek do to the others.

A host on an older GGOverlay ignores a shared link, so update the host.

## 2. Discord video

| Route | Other people's camera video? |
| --- | --- |
| [RPC / local IPC](https://docs.discord.com/developers/topics/rpc) | No video commands or events. Its scopes are [approval-only](https://docs.discord.com/developers/topics/oauth2) beyond 50 testers. |
| [Embedded App SDK (Activities)](https://docs.discord.com/developers/developer-tools/embedded-app-sdk) | No. Users, voice state and speaking events only. |
| [Social SDK](https://docs.discord.com/developers/discord-social-sdk/core-concepts/communication-features) | No video documented. |
| Bots / [voice gateway](https://docs.discord.com/developers/topics/voice-connections) | Receiving video is not documented; calls are end-to-end encrypted. |
| [StreamKit overlay](https://support.discord.com/hc/en-us/articles/223415707) | Names, avatars, who is speaking. No video found. |
| Self-bot with a user token | Against the [rules](https://discord.com/guidelines). Not considered. |

Screen-capturing Discord's popout window modifies nothing, and the [Terms](https://discord.com/terms)
do not mention screen capture either way. It is a grey area, needs screen-recording permission and
breaks when windows move, so it was not built.

**Discord's own alternative, no code:** pop out the call and turn on
[Stay On Top](https://support.discord.com/hc/en-us/articles/360041721052-Video-Calls), or on Windows
use Discord's game overlay video tiles. It shows everyone all the time rather than only the drinker.

## 3. Drink cameras (built)

### Using it

**⚙️ Settings → Drink cameras**: `Off` (default), `Watch others`, or `Watch, and show my
camera while I drink`. When someone owes a drink, a strip of tiles appears for everyone; in the
overlay it starts low in the middle (games with their own layout place it elsewhere). Press **Done** under your camera, or **Wait** to drink it later. `Ctrl+Shift+D` (`⌘⇧D`) is Done in a game.
In a game you can also wiggle the mouse over the strip and click.

### Pending drinks and "Done"

The host owns it, like scores (`src/core/rounds.ts`, `GameState.rounds`).

- Every penalty (rule or pace check) opens a **round** listing who drinks. "Finish my drink" does not.
- All of a round's tiles and cameras stay until **every** drinker in it has pressed Done. Someone who
  has pressed it shows "✓ done" and stays live until the round closes.
- One Done, or one Wait, covers everything you owe at that moment; a later penalty needs another.
- **Never presses Done:** the round expires after 60 s plus 3 s a sip, at most 3 minutes.
- **Disconnects:** after about 20 s of silence their drink is set aside. They still owe it when they return.
- **No camera, or cameras off:** a 🍺 tile with their name, and Done works the same. So the tiles
  appear even if nobody uses cameras. A friend's tile says why there is no picture: "Cameras off", "Only
  watching", or "Connecting video…". If they are sharing and yours are off, it offers **Turn on video**. Once you owe nothing, **Hide** dismisses them for you.
- Undo closes that call's round. Reset clears all; removing a player drops them.
- **Mixed versions:** a host on 2.1.0 opens no rounds. A guest on 2.1.0 cannot press Done, so their
  host waits out the timer. 2.3.2 and older do not report their camera setting, so those tiles give no reason.

### Video

`src/cams/mesh.ts`: each watching device links to each other one (6 links for four players). Setup
is one encrypted offer and one answer per link over the Nostr relays; video then goes directly
between computers, encrypted by WebRTC. Links stay up, but a camera is attached only during a round
its owner is in. 320×240, 15 fps, capped at 200 kbit/s per viewer. One window per computer does the
video: the overlay if it is up, otherwise the main window.

### Privacy

- Off until you choose otherwise. Video only, never audio.
- The camera is opened only while a round you are in is running, so its light means what it says.
- On macOS the app asks the system for the camera before first use; unasked, it would get a black picture.
- Hiding the overlay (`Ctrl+Shift+H`) stops your camera.
- The app records and stores nothing. It cannot stop a friend recording their screen.
- `Watch` or `share` reveals your IP address to the others in the room, as any direct call does.
- Anyone who has the room code can join and watch. They appear in the player list.
- Without the overlay, a minimised main window can still send; only the camera light shows it.

### Sharing the camera with Discord

- **macOS:** several apps can normally use one camera. **Not tested with Discord here.**
- **Windows:** not guaranteed. Some apps take the camera exclusively. Windows 11 has a per-camera
  **Multi-app camera** setting (Settings → Bluetooth & devices → Cameras). The app says this if the
  camera is busy. **Not tested.**

### STUN, TURN and cost

The app uses free public STUN servers (Cloudflare, Google), which is enough for most home networks.
When two networks block direct links (commonly put at 10–20% of connections, so with six links a
group may well hit one), that pair sees 🍺 tiles instead of video.

The fix is a TURN relay, which needs an account, so **none was set up**.
[Cloudflare Realtime TURN](https://developers.cloudflare.com/realtime/turn/faq/) gives 1,000 GB a
month free, then $0.05/GB; this use would be a few GB at most. Do not ship its key in a public app:
it needs either a small token service or each player pasting short-lived details. `Settings.ice`
takes TURN entries, but there is no screen for it yet.

### CPU and bandwidth while gaming

Worst case (all four drinking, all sharing) is three 200 kbit/s streams each way, about 0.6 Mbit/s up
and down, only while a round is open; near zero otherwise. CPU is **not measured**. Expect three
small software encodes and three decodes during a round. Measure on the slowest gaming PC.

## 4. Settings

One settings screen, ⚙️, on phones and desktop; the overlay shows the same one. Each setting has one home.

| Section | Settings | Saved |
| --- | --- | --- |
| Drink cameras | off / watch / share, which camera (such as OBS Virtual Camera), video size, overlay opacity | on your device |
| Popups | seconds on screen, overlay size | on your device |
| Sound | chime, soundboard volume | on your device |
| Overlay panel (desktop) | corner, scale, opacity, accent, compact, wiggle | on your device |
| Positions and panel size | set by dragging, kept apart for each game | on your device |
| Spotify (Mac) | how far the skip buttons jump | on your device |
| This game | drink check on or off, how long to wait for Done | in the game, set by the host |

Game rules live in the game so every screen agrees; the host's last choice is also used for the next
game they host.

**Placing things takes only the mouse.** Wiggle over the overlay, then drag or resize what you see.
**✥ Arrange** (on the awake overlay, or in Settings) puts samples of the cameras and popups on screen,
outlines the parts of a known game to keep clear, and has Undo, Reset and Done. Hotkeys are only a
backup for games that lock the cursor.

**Advanced** has undo, reset for this game's layout, reset for every size and position, and reset for
looks and timing. Undo takes back a reset too. None of them touch the camera choice, the game's rules
or connections.

## 5. How it fits together

```
          host's device                              every device
  engine.ts + rounds.ts  ── GameState ──▶  session.ts ──▶ controller.ts ──▶ screens / overlay
  (who owes, how long)      (snapshot)          ▲              │  personal Settings (store.ts)
                                                │              ▼
                        camera setup messages ──┘         DrinkCams.tsx     what you see
                                                          useDrinkVideo.ts  when the camera runs
                                                          mesh.ts           links between players
```

- **One owner per fact.** Who is drinking and the game rules: the host, in `GameState`. How things
  look on your screen: `Settings` in `store.ts`, with slider ranges in `LIMITS`.
- **One owner for positions.** `src/overlay/layout.ts` decides where the panel, cameras and popups
  sit for each game; the pieces only report where they were dragged to. See
  [auto-triggers.md](auto-triggers.md#where-things-sit-per-game).
- **Video never touches the game state.** It reads who is in a round and nothing flows back; Done is
  an ordinary action like any other.
- **Spotify is independent** of the game: `src/spotify` and `desktop/spotify.cjs`, behind a small
  interface (`src/spotify/api.ts`) that a Windows version can implement.
- **Adding a setting:** a field and default in `store.ts`, a range in `LIMITS` if it is a number, a
  control in `src/settings/SettingsScreen.tsx`.

## What you need to do

Nothing to create or pay for. To try it:

1. Each player picks a Drink cameras setting in ⚙️ and allows the camera when asked.
2. Mac: allow GGOverlay to control Spotify when asked.
3. Because the Mac app is ad-hoc signed, macOS will probably ask for both again after each update.
   Signing releases with one stable certificate should avoid that (not tested).

Decide later: whether to add TURN, and whether to build Windows Spotify control.

## What was verified

| Checked for real | How |
| --- | --- |
| Rounds, Done, timeouts, disconnects | Unit tests |
| Video arrives, nothing sent before a round or after Done | `tests/e2e/cams.spec.ts`: three Chromium players, fake cameras, sender statistics |
| Video in the desktop overlay, between it and a browser; hide stops it; Done hotkey handler | `tests/e2e/desktop-cams.spec.ts` |
| Spotify panel and its buttons | Same file, with a stand-in for Spotify |
| Settings saved across restarts, host-only rules, reset, drag, resize, previews | `tests/e2e/settings.spec.ts` |
| Real Spotify 1.3.3 on macOS 26: read, volume, seek, play, pause, previous | Run once by script, muted, then restored |

**Not verified:** a real webcam or the system permission prompts; sharing a camera with Discord;
two computers on different networks; Windows or Linux; a packaged build (the two new permission
texts in `package.json`); Spotify "next"; the real global `Ctrl+Shift+D` keypress; listen along;
CPU use.
