# Working on GGOverlay

Several Claude sessions work on this repo at once, each in its own git worktree, on a computer the
owner is using.

## Rules and detection

Before adding or changing a rule, an event or a detector, follow `docs/making-rules.md`. In short: write
the look-alikes that must not count before the code, copy real log lines, and turn every bug report into a
failing test before fixing it, then look for the same mistake elsewhere. `tests/unit/every-rule.test.ts`
covers every event and ruleset by itself and fails for an event without examples.

## Testing without getting in the way

- `npm run build && npx playwright test` is invisible: `playwright.config.ts` sets `GG_QUIET`, so app
  windows are transparent, silent, unclickable, never focused and take no global shortcuts.
  `GG_SHOW=1` makes a run visible; use it only when the owner asks to watch.
- Test ports come from the checkout's path (`tests/e2e/ports.ts`). Use them; never hardcode one.
- Open a visible app only when the owner asks, or a flow needs their eyes or hands. Say so first,
  and keep to one visible app at a time across all sessions.
- Stop only the processes you started, by their task or process id. Never `pkill` by name.
- On macOS, live camera tests need `open -n node_modules/electron/dist/Electron.app --args "$PWD"`;
  an app started from a shell is refused the camera without a prompt.
