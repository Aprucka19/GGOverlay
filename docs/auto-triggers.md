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
- Announcements: mid-screen, newest first, yours included. **Got it** closes one, and they time out.
- **Done** and **Wait** are only under your own camera, below the picture, which stays until you press one. Each
  covers everything you owe at that moment. Waiting drinks go to a ⏳ counter beside the sound buttons, which opens them.
  **Resume** there (or on the game screen) puts your camera back up, and tells everyone. A camera left unanswered
  comes down after a minute or so, and the drink moves to waiting. Undo is in the opened panel, over the last 15 entries.
- The sound and music buttons on the strip, the buttons on notices, and Done and Wait under a video take a click
  without waking the overlay. A list long enough to scroll takes the mouse as a whole.
- Its look (`sts2.css`) is drawn in CSS; no game art or fonts are used.

For Minecraft the picture fills any screen, so everything is placed by the screen's edges: the strip
left of the boss bars, drink videos down the left above the chat, announcements above the crosshair.
Its look (`winecraft.css`) follows the Winecraft rulebook: lined paper, ink and a green spine.

The design assumes the game is full screen. In a window, drag the pieces into place.

## WE'RE ALL IN!

The log names no winners, so the game window is read, on Windows only, with the recogniser built into
Windows (`ocr.ps1`). In a 1v1 the two names stay at the top while it is played, and the loser is whoever
is not on the last WINNER screen once the names have stayed away for twelve seconds. Scores are not
counted, since some minigames are first to a number and others most points on a timer. A free-for-all
says "Free For All!" at the top and is read the same way, the name under WINNER being its winner.

A team game says "Red Team vs Cyan Team" and WINNER names a colour, so each player on the other side is
charged. Who is on which side is read before the game starts: from the names in the black boxes either
side of VS (a name has to hold still for two readings, as the boxes spin), from the list of a team's
members on the betting screen, and from "You are on the Red Team!". A player none of those placed is not
charged, so a missed name means a missed drink, not a wrong one. The log is read only for who is in the
game.

One computer is enough at a table of two. With more, players are matched by their name in the game or
at the table. 1v1s are checked against a recording of three timed minigames. Free-for-alls, team games
and the rounds of a first-to-three have only been checked against a video and not yet tried live.

## Minecraft: Java Edition

The game writes every chat line to `logs/latest.log`, and deaths and advancements are chat lines, so
the log is all that is read; no mod is needed. Lines typed by players are told apart from the game's
own and ignored. Each computer reports only its own player. The game must be in English with chat
shown; the connection says so when it is not. The game begins a new log at midnight without saying who
is playing, so the name is then taken from the logs before it.

| Event | From |
|---|---|
| Dies | the death message |
| Murders a teammate | the victim's death message, reported by the murderer's computer. The victim's own death is then left out, if the murderer is connected and has GGOverlay running |
| First to an advancement | the advancement message; the host remembers who was first for the whole game. Someone who had it earlier in the same chat counts as first, even without GGOverlay |
| Dies in the Nether | the server add-on |

Chat does not say where somebody died. `integrations/minecraft/winecraft-datapack` is a small data
pack that does: copy it into the server world's `datapacks` folder and run `/reload`. Without it a
Nether death counts as an ordinary one.

**Tests.** All 104 death messages in the 26.4.1 language file were run through the reader.
`tests/unit/minecraft-night.test.ts` plays whole evenings: four players' logs, four detectors, the real
ruleset, with midnights and restarts, against totals worked out separately from the rulebook.
`tests/unit/random.test.ts` does the same kind of thing to the game's state, the Slay the Spire log and the room.

## Empty glasses

With `"pace": { "minutes": 30, "sips": 20, "glass": true }` the timed check asks for an empty glass, not
a new drink: totals are rounded up to the next whole glass (20 sips), and to at least what the pace
asks for since the last check, so nobody drinks ahead. Checks missed while the host's computer was asleep are not made up for. Drinks already owed or waiting count as part of it, and Done clears them all.

**⏸ Pause** asks the team for a break, in a meeting. If everyone agrees the clock stops, until a second vote starts
it again from where it was. Deaths and other rules still count during a break.

## Meetings

A rule of type `meeting` makes nobody drink. It opens a meeting over the game with everyone's camera,
and the team votes on whether the accused drinks, and how much. The accused has no vote, and cannot change the
amount, name someone else or end the meeting. Changing the question restarts the vote. All the
others have to agree. A nay keeps the meeting open, to change the punishment and vote again; ending it lets
the accused off. Players who are offline are not waited for.
**Smaller** and **Bigger** size it over the game, from a corner to the whole screen, and it stays that way.
**🔔 Meeting** calls one without a rule. A meeting ends with the vote, with **End meeting**, or by
itself after 15 minutes. Versions before 2.3 do not know this type, so everyone needs to update.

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
| r0 dies in a fight | log | both | Replayed. Live, giving up a run fired it wrongly, and so did abandoning an old one from the main menu; both fixed, not retried live. The last player to fall gets no death line, so losing the encounter counts too |
| r1 loses 20+ HP in one enemy turn | screen + log | both, Mac only | **Experimental.** Live with the threshold lowered to 5 (a 6 HP hit fired). Misses damage taken outside the enemy turn (by design) |
| r2 finishes a fight without losing HP | save | host | Matches run history's meaning (`damage_taken` 0). Live, for both players: the save is written about a second before the win is logged. A save older than 30 s is ignored |
| r3 uses a potion | log | both | Good. Replayed, exact. Live |
| r4 heals at a campfire | log | both | Good. Replayed, exact |
| r5 loses rock-paper-scissors | log + save | host | **Unverified.** The session had no contested relic. The log shows the contest; only the save shows who won |
| r6 loses a split map vote | log | both | Unit-tested, never seen for real. Live, it fired wrongly when a co-op run followed a solo one: the last solo vote was still counted. Fixed and replayed on that night's logs |
| r7 gets a curse | save | host | Curses in the session came from events, which the log does not record, so only the save works. Unverified live. Reported when the room ends. A curse from a run's opening room used to be missed; fixed, unit-tested |
| r8 elite defeated | log | both | Good. Replayed, exact |
| r9 boss defeated | log | both | Good. Replayed, exact |
| r10 run ends | log | both | Good. Replayed, exact. Live. A run abandoned while playing counts; one abandoned from the main menu does not |

The joining player's machine writes no run save in co-op (read from the game's code, not tried),
so r2, r5 and r7 come from the host, for both players once the teammate has connected the game too.
For a teammate who has not, the host can tick the option to report them. Either way it works only with
exactly two players in the room; with more, only the host's own are noticed.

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
5. Follow [making-rules.md](making-rules.md): every event needs real examples and look-alikes, or the tests fail.
6. Ship a built-in ruleset for it in `rulesets/` (`node scripts/build-rulesets.mjs` reindexes), add
   tests, verify against the running game, then release with a new version number.

For a screen-only game the source takes a capture region (fractions of the display) and reads
text from it with `screenReader.text()`. The only recogniser so far is Apple's Vision
(`ocr.swift`, compiled on first use, needs the Xcode command line tools).
