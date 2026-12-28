# Automatic rule triggering (prototype)

## Two kinds of ruleset

| | Manual | Automatic |
|---|---|---|
| Marked | nothing | ⚡ in lists, on rules and on the game screen |
| `game` field | absent | an integration id, such as `sts2` |
| Rules | tapped by hand | each may name an `event`; the rest are tapped |
| Connections | not shown, nothing is watched | each player connects their own game |

Anyone can write or adjust rulesets of either kind for the games the app already knows. **A new
game, or a new event for a known game, needs a new release**, tested against that game first.

How the interactions are settled:

- Only an explicit `event` fires a rule. Wording never does; it is used to *suggest* events when a
  manual set is made automatic in the editor.
- Table events (elite, boss, run end) can only be "everyone drinks". Events that happen to one
  player can be one, everyone else, or everyone. "Keep pace" rules are never automatic.
- Several rules may name the same event; all of them fire.
- Watching runs only while the rules in play are for the game this computer connected. Switching
  to a manual set or another game stops it and clears the connection. The screen is read only if a
  rule needs it and the player allowed it.
- A detection made against rules that were just switched is refused.
- A player who is not connected reports by hand. Manual tapping always works, including on ⚡
  rules; a tap and a detection within 10 seconds count once.
- A game or event this version does not know is kept intact, shown as needing a newer version, and
  never fired. Rulesets can therefore be shared ahead of an update.
- Versions up to 2.1.0 drop `game` and `event`, so a host on one turns an automatic set into a
  manual one. **A release with this feature needs a new version number** so players are told to
  update.

Each desktop player is off until they press **Connect** under Connections, on the game screen or
from the overlay's settings button. What fired is listed there with Undo.

## Where things sit, per game

`src/overlay/layout.ts` holds a design per game; a manual ruleset keeps the player's own corner
panel. Each arrangement is saved per computer under its own key, so changing one game's leaves the
others alone. **✥ Arrange**, on the awake overlay or in Settings, drags and resizes the real pieces
(samples stand in when there is nothing to show), with Undo and Reset.

For Slay the Spire 2 (measured on a 16:9 combat screen):

- Resting: a wide, short strip with the scores and timer. If the screen has a band above the game's
  picture (a letterboxed or notched Mac) it sits there; otherwise in the empty stretch of the game's
  top bar. Waking it opens the full panel downwards, over the game.
- Drink videos: a column down the left edge, under the relics and left of the characters. The
  pictures shrink as more people drink, and each shows the sips that player still owes.
- Announcements: mid-screen. What you owe stacks there, newest first, until you answer each with
  **Done** or **Wait**; waiting drinks leave the middle of the screen for a ⏳ counter beside the sound buttons, which opens them. A camera left unanswered
  comes down after a minute or so, and the drink moves to waiting. Other players' penalties are
  news with **Got it**, and time out. Undo is in the opened panel, over the last 15 entries.
- The sound and music buttons on the strip, the buttons on notices and Done on a video take a click
  without waking the overlay. A list long enough to scroll takes the mouse as a whole.
- Its look (`sts2.css`) is drawn in CSS; no game art or fonts are used.

The design assumes the game is full screen. In a window, drag the pieces into place.

## Connections

Everyone connects their own game on their own computer. Each computer publishes a small `link`
on its player (game, waiting / connected / needs attention, HP reading on, reporting the
teammate), so the whole table sees who is set up. "Connected" means the game's process is running
and the detector is on; it does not prove that events are being read. Phones and browsers show as
not set up.

## Which input: the screen, or the game's own data?

Checked against Slay the Spire 2 v0.111.1 on macOS and one real 2 h 15 min co-op session.

| | Game log | Run save / history | Screen reading | A game mod |
|---|---|---|---|---|
| Accuracy | Exact, named events | Exact, but only between rooms | Depends on layout, resolution, animations, covering windows | Exact |
| Delay | Flushed on every line (project setting `flush_stdout_on_print`) | Written as a room ends | Capture plus about 23 ms to read | Immediate |
| CPU | 6 MB log parsed in 26 ms; idle watcher 0.14% of a core | A small JSON read when it changes | During fights, one look a second: window capture 110–300 ms wall, reading about 40 ms. The app and its helper together took about 12% of one core | Negligible |
| Privacy | No permission needed. Holds Steam ids, which never leave the parser's caller | Same | Needs Screen Recording permission | Changes the game install |
| Other games | Only games that log events | Only games with readable saves | Works on anything visible, one calibration per game | Per game |

**Recommendation:** read the game's own data first and use the screen only for what the data does
not record, triggered by the data. Here that is one number (HP), sampled once a second while the
log says a fight is on and compared across the enemy's moves. Only the game window is captured.

A mod (the game ships a mod loader) would give exact HP, decks and relic throws to both players.
It was not built: both players would have to install it, the game keeps modded saves apart from
normal ones, and game updates can break it.

## The Spire Spirits rules

"Replayed" means run over a real co-op session's log and matched against its run history.
"Live" means seen firing while a solo run was being played.

**Single-player logs far less than co-op** (no debug lines): position comes from map votes, the
HP watcher from monster-move lines, and campfire heals from the save.

| Rule | Source | Host / joiner | How far to trust it |
|---|---|---|---|
| r0 dies in a fight | log | both | Replayed. Live, giving up a run fired it wrongly; fixed, not retried live. The last player to fall gets no death line, so losing the encounter counts too |
| r1 loses 20+ HP in one enemy turn | screen + log | both, Mac only | **Experimental.** Live with the threshold lowered to 5 (a 6 HP hit fired). Misses damage taken outside the enemy turn (by design) |
| r2 finishes a fight without losing HP | save | host | Matches run history's meaning (`damage_taken` 0). Unverified that the save already holds the fight's figure when the win is logged |
| r3 uses a potion | log | both | Good. Replayed, exact. Live |
| r4 heals at a campfire | log | both | Good. Replayed, exact |
| r5 loses rock-paper-scissors | log + save | host | **Unverified.** The session had no contested relic. The log shows the contest; only the save shows who won |
| r6 loses a split map vote | log | both | Unit-tested. The session had 72 moves and no split, so never seen for real |
| r7 gets a curse | save | host | Curses in the session came from events, which the log does not record, so only the save works. Unverified live. Reported when the room ends |
| r8 elite defeated | log | both | Good. Replayed, exact |
| r9 boss defeated | log | both | Good. Replayed, exact |
| r10 run ends | log | both | Good. Replayed, exact. Live. An abandoned run counts |

The joining player's machine writes no run save in co-op (read from the game's code, not tried),
so r2, r5 and r7 come from the host. The host can tick "also report my teammate's" to cover them;
that works only with exactly two players.

Other limits:

- A game update can change log wording and silently stop detection. `tests/unit/detect.test.ts`
  holds the line shapes; compare them with a fresh log after an update.
- The curse list is copied from the game's curse pool and needs the same check.
- If a person reports an event more than 10 seconds before or after it is detected, it counts twice.

## How it fits together

- `desktop/detect/` (main process): a *source* per game. It watches files or the screen and emits
  `{ type, who: 'me' | 'mate' | 'all', at }`. `tail.cjs`, `screen.cjs` and `hp.cjs` know nothing
  about any game.
- `src/core/integrations.ts`: the games and events the app knows, used by the editor, the ruleset
  checks and detection.
- `src/detect/` (page): `autofire.ts` turns an event into ordinary `trigger` actions, `AutoDetect.tsx` runs the detector and publishes the connection (it
  draws nothing), `Connections.tsx` is the panel.
- The engine counts a detection once: the action carries a `key` naming the moment (the map
  position, not a clock), so two machines reporting one boss kill score it once, and an undone
  event does not come back from the other machine. A host on an older version ignores the key and
  only has its usual 10 second cooldown.

## Adding another game

1. Find what the game records: a log, a save, an events API. Reach for the screen last.
2. Write `desktop/detect/<game>.cjs` exporting a create function that takes
   `{ emit, status, mates, screenReader }` and returns `{ close() }`. Keep line parsing pure and
   test it with real lines. `at` must be the same on every player's machine.
3. List it in `SOURCES` in `desktop/detect/index.cjs`, and its process names in `PROCESSES`.
4. Add the game and its events to `INTEGRATIONS` in `src/core/integrations.ts`. Mark table events
   and anything needing the screen or the run host, and note how far each has been tested.
5. Ship a built-in ruleset for it in `rulesets/` (`node scripts/build-rulesets.mjs` reindexes), add
   tests, verify against the running game, then release with a new version number.

For a screen-only game the source takes a capture region (fractions of the display) and reads
text from it with `screenReader.text()`. The only recogniser so far is Apple's Vision
(`ocr.swift`, compiled on first use, needs the Xcode command line tools).
