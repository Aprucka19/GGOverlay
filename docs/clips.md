# Clips

The last 30 seconds of the game, saved when something worth keeping happens. For Windows 10 and 11, and macOS (see below);
no OBS, Game Bar or anything else to install.

## Using it

- **Whoever records:** ⚙️ → Clips → **Record clips of my games**. While in a room, **📼** (on the game
  screen or the overlay) or `Ctrl+Shift+S` saves a clip.
- **Friends:** press **Include my camera** when asked, once. Nothing else.

Each clip is one video in `Videos\GGOverlay Clips`, named by date, time and who saved it:

- the screen the overlay is on,
- everything the computer plays (so friends' voices in Discord) and your microphone,
- down the left side, a bordered card for each player who agreed (including you), with their camera,
  name and drinks at that moment.

The file appears a few seconds after pressing Save: it waits for friends' cameras, then draws them on.
A camera that arrives too late, or a failure while drawing, leaves separate `… camera.mp4` files
instead, so nothing is lost.

## Sharing clips with the group

GGOverlay does not upload anything itself. It saves into a folder, and a drive app does the rest:

1. One person makes a folder in Google Drive (or OneDrive) and invites the others by name. Do not use
   "anyone with the link": clips hold faces and voices.
2. Whoever records installs [Google Drive for desktop](https://www.google.com/drive/download/) (or uses
   OneDrive) and adds the shared folder as a shortcut in their own drive.
3. In GGOverlay: ⚙️ → Clips → **Save clips to…**, and pick that folder.

Everyone else just opens the shared folder. If the folder cannot be used when a clip is saved, for
instance because the drive app is not running, the clip goes to `Videos\GGOverlay Clips` and a note
says so. Clips take up the folder owner's storage, at about 20 to 40 MB each.

## macOS

Sharing a camera into someone else's clip is the same everywhere. Recording on a Mac is built but
**has not been tried on one**:

- Recording what the Mac plays (friends' voices) needs macOS 14.2 or later.
- The first time, macOS asks to allow the microphone, screen recording and system audio recording
  (System Settings → Privacy & Security). After changing one, quit and reopen GGOverlay. If something
  is refused, a note on the game screen says so.
- The app is not signed with an Apple certificate, so macOS may ask again after an update.
- The save shortcut is `⌘+Shift+S`, taken only while recording.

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
