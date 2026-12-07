# Verify kit

Lets an agent check its own work by running the app for real: start it locally on fake data, sign in as test people,
open every screen and click through the change, instead of reading the code and guessing. Eric stops being the
person who finds out whether a change works. Idea from Lauren Tan's talk on trusting coding agents (Dec 2026):
verification is what lets you trust an agent, and a *feature map* is what lets it find a screen from a vague report.

## Pieces (per app)

| Piece | What | Hub's copy |
|---|---|---|
| Feature map | How a person reaches every feature: route, clicks, test person, code, API. Ends with a `smoke` block, one line per screen with text that must or must not show. | `hub/docs/feature-map.md` |
| Fake data seed | Made-up clients, people and items covering each screen (public repos: example.org only). Values stored the way the app writes them. | `hub/scripts/verify-seed.sql` |
| Runner | Starts the app locally on its own throwaway database, signs in as each smoke-list person in headless Chrome, fails a screen on a page error, a console error, a 4xx/5xx API call, the app's error box, a blank screen or wrong text; saves a screenshot of every screen. `--serve` leaves it running for hands-on checks in the browser pane. | `hub/scripts/verify.mjs` |
| Skill | `/verify`: read the map, run the smoke check, reproduce or check by hand, add a smoke line, report. Symlinked to `~/.claude/skills/verify`. | `skill/SKILL.md` |
| Bug reports | `/repro <client> <item>`: the bug-repro agent (`kits/agents/agents/bug-repro.md`) reproduces a client's problem report in its own worktree, on fake data, and leaves a failing test, the cause and, if small, a fix; the main session checks it and brings Eric the verdict and a plain-words answer. Symlinked to `~/.claude/skills/repro`. | `repro/SKILL.md` |

## Adding it to another app (Workers + D1 standard stack)

1. A local stand-in sign-in that works only on localhost behind a dev flag (the hub's is `HUB_DEV=1` + `x-dev-email` in `src/access.js`; the page stores `?as=` and sends the header). Never relax the real sign-in.
2. Copy `hub/scripts/verify.mjs`; change `PORT`, the wrangler config name, the database binding and `EXPECTED` (requests that fail locally by design).
3. Write the seed: one fake record for each screen and role, plus a second client to test isolation.
4. Write the feature map: let an agent explore the routes and code for a first draft, then check every row by opening it.
5. Run until PASS, then add the app to the table in `skill/SKILL.md`.

## Lessons

- 2026-12-07: a seed value in the wrong format (a date-time where the app stores a plain day) made three screens 500. Store values the way the app writes them.
- 2026-12-07: folded sections hide text from `innerText`; the runner matches `textContent`, so folded content counts.
- 2026-12-07: the local Worker's `console.error` is only in wrangler's local log store (query it; see the skill), not in the dev process output.
- 2026-12-07 (PR #282): `--stop` killed wrangler's process group but its workerd child kept serving, and the next run (even with `--reset`) silently reused it and its hand-edited data, failing a screen that was fine. `--stop` now waits for the port and stops a workerd still on it; `--reset` refuses while a hub is running. Chrome can take over 15 s to start on a cold CI runner: the runner waits 60 s.
