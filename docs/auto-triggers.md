# Automatic rule triggering (prototype)

Each desktop player can let GGOverlay watch their own game and fire rules. It is off until they
pick a game in the **Auto-detect** panel during a game. What fired is listed there with Undo.

## Which input: the screen, or the game's own data?

Checked against Slay the Spire 2 v0.111.1 on macOS and one real 2 h 15 min co-op session.

| | Game log | Run save / history | Screen reading | A game mod |
|---|---|---|---|---|
| Accuracy | Exact, named events | Exact, but only between rooms | Depends on layout, resolution, animations, covering windows | Exact |
| Delay | Flushed on every line (project setting `flush_stdout_on_print`) | Written as a room ends | Capture plus about 23 ms to read | Immediate |
| CPU | 6 MB log parsed in 26 ms; idle watcher 0.14% of a core | A small JSON read when it changes | Text reading 13 ms CPU per look, 48 MB helper. **Capture cost not measured** | Negligible |
| Privacy | No permission needed. Holds Steam ids, which never leave the parser's caller | Same | Needs Screen Recording permission | Changes the game install |
| Other games | Only games that log events | Only games with readable saves | Works on anything visible, one calibration per game | Per game |

**Recommendation:** read the game's own data first and use the screen only for what the data does
not record, triggered by the data. Here that is one number (HP) looked at twice per enemy turn,
when the log says the turn starts and ends, so there is no continuous capture.

A mod (the game ships a mod loader) would give exact HP, decks and relic throws to both players.
It was not built: both players would have to install it, the game keeps modded saves apart from
normal ones, and game updates can break it.

## The Spire Spirits rules

"Replayed" means run over the real session's log and matched against the game's run history.
**Nothing here has been verified while the game was running.**

| Rule | Source | Host / joiner | How far to trust it |
|---|---|---|---|
| r0 dies in a fight | log | both | Good. Replayed. The last player to fall gets no death line, so losing the encounter counts too |
| r1 loses 20+ HP in one enemy turn | screen + log | both, Mac only | **Experimental.** Logic unit-tested; never run against the game's screen. Misses damage taken outside the enemy turn (by design) |
| r2 finishes a fight without losing HP | save | host | Matches run history's meaning (`damage_taken` 0). Unverified that the save already holds the fight's figure when the win is logged |
| r3 uses a potion | log | both | Good. Replayed, exact |
| r4 heals at a campfire | log | both | Good. Replayed, exact |
| r5 loses rock-paper-scissors | log + save | host | **Unverified.** The session had no contested relic. The log shows the contest; only the save shows who won |
| r6 loses a split map vote | log | both | Unit-tested. The session had 72 moves and no split, so never seen for real |
| r7 gets a curse | save | host | Curses in the session came from events, which the log does not record, so only the save works. Unverified live. Reported when the room ends |
| r8 elite defeated | log | both | Good. Replayed, exact |
| r9 boss defeated | log | both | Good. Replayed, exact |
| r10 run ends | log | both | Good. Replayed, exact. An abandoned run counts |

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
- `src/detect/` (page): `games.ts` maps event types to rules, `autofire.ts` turns an event into an
  ordinary `trigger` action, `AutoDetect.tsx` is the panel.
- The engine counts a detection once: the action carries a `key` naming the moment (the map
  position, not a clock), so two machines reporting one boss kill score it once, and an undone
  event does not come back from the other machine. A host on an older version ignores the key and
  only has its usual 10 second cooldown.

## Adding another game

1. Find what the game records: a log, a save, an events API. Reach for the screen last.
2. Write `desktop/detect/<game>.cjs` exporting a create function that takes
   `{ emit, status, mates, screenReader }` and returns `{ close() }`. Keep line parsing pure and
   test it with real lines. `at` must be the same on every player's machine.
3. List it in `SOURCES` in `desktop/detect/index.cjs`.
4. Add bindings to `GAMES` in `src/detect/games.ts`. A binding names a rule id and the wording its
   trigger should have, so a ruleset numbered differently cannot misfire.

For a screen-only game the source takes a capture region (fractions of the display) and reads
text from it with `screenReader.text()`. The only recogniser so far is Apple's Vision
(`ocr.swift`, compiled on first use, needs the Xcode command line tools).
