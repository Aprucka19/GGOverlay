# Clips

The last 30 seconds of the game, saved when something worth keeping happens. For Windows 10 and 11;
no OBS, Game Bar or anything else to install.

## Using it

- **Whoever records:** ⚙️ → Clips → **Record clips of my games**. While in a room, **📼** (on the game
  screen or the overlay) or `Ctrl+Shift+S` saves a clip.
- **Friends:** press **Include my camera** when asked, once. Nothing else.

Each clip is one video in `Videos\GGOverlay Clips`, named by date and time:

- the screen the overlay is on,
- everything the computer plays (so friends' voices in Discord) and your microphone,
- down the left side, a bordered card for each player who agreed (including you), with their camera,
  name and drinks at that moment.

The file appears a few seconds after pressing Save: it waits for friends' cameras, then draws them on.
A camera that arrives too late, or a failure while drawing, leaves separate `… camera.mp4` files
instead, so nothing is lost.

## Trying the layout alone

With a game hosted, `npm run fake-friends -- <game code>` adds three pretend players with
test-pattern cameras (add a number for more or fewer). Turn on **Let friends' clips include my camera**
to get your own card as the fourth. Ctrl+C removes their cameras; host a new game to clear their names.

## What to know

- Recording is off until turned on, and runs only while you are in a room.
- "Everything the computer plays" includes music and notification sounds. Tell friends their voices are recorded.
- A friend's camera stays on while someone records, and a note says so. It is sent, straight to the
  recorder, only when a clip is saved.
- Play in borderless or windowed mode, as the overlay needs anyway.
- A player whose network blocks direct links cannot send their camera (the same limit as drink cameras).

## How it works

`src/clips`: the main window keeps compressed pictures and sound in memory (`recorder.ts`, hardware
H.264 where there is one, 720p in software otherwise) and writes an MP4 only on save (`clips.ts`).
Room messages say who is recording and ask for a save; camera files travel over a WebRTC data channel
(`transfer.ts`), and `compose.ts` draws the cards onto the game afterwards (`cards.ts` places them). `desktop/clips.cjs` names the screen, writes the files and holds the hotkey.

## Cost

Measured once on a Ryzen 7 5700X with an RTX 4070 SUPER, 1920×1200 screen, mostly still: about 0.35 of
one CPU core and under 10% of the video encoder; 20 MB for a half-minute clip. A game moves more, so
expect larger files (up to about 40 MB). Saving a 30-second test picture at 720p with two cameras took
about 9 seconds from button to file, 3 of them waiting for friends. **Not measured:** frame rate in a game, computers without a
hardware encoder, friends' camera load, Windows 11.
