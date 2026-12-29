# Making rules that hold up

Nearly every bug so far was a situation nobody had asked about, not a mistake in the usual case. This is
the list to go through for any rule, and what is checked for you.

## 1. Any rule, before it is written down

- **When exactly does it count, and what comes close but does not?** "Dies" is not "gives up the run".
- **Two at once, or everyone?** Both players untouched means both make the other drink.
- **Many times in a few minutes?** Add up a bad half hour for the unluckiest player.
- **Two rules for one moment?** Say which counts. A murder is not also the victim's death.
- **One causes it, another suffers it: who drinks?**
- **Can it be done, or avoided, on purpose?** If people will argue about it, make it a meeting.
- **Does it work with two players? With four?**

The rule editor and **Make with AI** ask the same questions (`src/core/ruleQuestions.ts`), and the editor warns
about what it can see for itself. A ruleset submitted to the community library is put through the checks below.

## 2. An event the app detects by itself

Work out where each of these leaves the rule. Each has gone wrong at least once.

| Situation | What went wrong |
|---|---|
| Left over from before: an earlier run, solo game or fight | A solo map vote counted in the next co-op vote |
| Ended some other way: quit, abandoned, crashed | An old run thrown away from the menu counted as a death |
| The log starts again: a restart, or midnight | Minecraft deaths stopped counting after midnight |
| Switched on halfway through | The player's name had already gone by |
| Someone is not connected, not running the app, or offline | Nobody drank for a murder |
| Only one computer can see it (`needs: 'run-host'`) | Only one of two untouched players was reported |
| Rare wording: named weapons, long names, another language | Mace and trident kills were missed |
| A player types it in chat | Never happened; keep it that way |
| Cannot be read at all | Failed silently. Always show a status the player can act on |

Then:

1. Get real lines. Play it, or take them from the game's own files, and check **every** wording the game has, not a few.
2. Add the event to `INTEGRATIONS`, and to `tests/unit/event-examples.ts` with what happens **and** the look-alikes.
3. Write the look-alikes first and see them fail.
4. If the event depends on what came before, add it to the random runs in `random.test.ts`, or the evenings in `minecraft-night.test.ts`.
5. Try it once in the real game before releasing. Anything not tried says so in its `note`.

## 3. When a bug turns up

1. Save the log lines, and make a test that fails because of them.
2. Fix it.
3. Ask what kind of mistake it was, look for it in the other events and the other games, and add a row above if it is new.

## What `npm test` checks without being asked

`tests/unit/every-rule.test.ts` tries every event with every "who drinks" at tables of two to four: the
right people are charged; two at once both count; repeats count once; the next one counts again; undo holds;
meetings, breaks and waiting drinks do not swallow it; weak drinks never round to nothing. An event with no
examples fails. Every file in `rulesets/` must load unchanged, name real events, and survive being submitted.

It cannot tell whether the game still writes what we expect. After a game update, compare the examples
with a fresh log.

## Known gaps

- Slay the Spire: the same thing in the same spot of a **new** run within five minutes counts once.
- An automatic meeting rule that fires while another meeting is open is dropped.
- The 20 HP rule reads the screen, on a Mac only, and has no log to check it against.
