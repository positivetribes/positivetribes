---
name: verify
description: Verify an app change or a bug report by running the app for real, not by reading code. Starts the app locally on fake data, signs in as test people, opens every screen in the app's feature map and reports page errors, failed API calls and wrong or leaked text; then reproduces the specific report or checks the specific change hands-on in the browser pane. Use when Eric says /verify, "check it works", "reproduce this", a client reports a problem, before calling a hub or app change done, and before opening its pull request.
argument-hint: "[app] [what to check: a hub item, a report, a screenshot, or the current change]"
---

The point: the agent checks its own work, so Eric is not the one finding out whether it works. A change is done when it has been run, not when it has been written. Kit: `/Users/eroberts/Projects/PositiveTribes/kits/verify/` (README explains the pattern).

## Apps set up so far

| App | Feature map | Runner | Fake data |
|---|---|---|---|
| Tribe Hub (`hub`, default) | `PositiveTribes/hub/docs/feature-map.md` | `node scripts/verify.mjs` in `hub/` | `hub/scripts/verify-seed.sql` |
| Apps made from `kits/starter` | `docs/feature-map.md` in the app | `npm run verify` (API checks, no browser) | `scripts/verify-seed.sql` |

An app not in this table has no verify setup yet: say so, and offer to build one with the kit README's steps before going on.

For a client's problem report, `/repro` runs the whole reproduce-first loop (an agent in its own worktree, a failing test, the verdict and a client answer).

## Steps

1. **Read the feature map first.** Map the report or change to its screen, route, test person and code using the map, not by searching the codebase from scratch. A vague report ("the waiting thing is wrong", a screenshot with "???") becomes: which screen, which person, which click.
2. **Run the whole smoke check** (in the app folder): `node scripts/verify.mjs`. Every screen must pass before and after the change. On FAIL: read the problem lines, open the screenshot in `.wrangler/verify/shots/`, and find the server error (below). A failure that is the fake data's fault, not the app's, is fixed in the seed, with a comment on why.
3. **Reproduce or check the specific thing by hand** in the built-in browser pane: `node scripts/verify.mjs --serve`, then open `http://localhost:8791/?as=<test email>#/<route>`. Click through it as that person would. Confirm with the API, not just the screen, e.g. in the page: `await (await fetch('/api/c/demo/items', { headers: { 'x-dev-email': '<email>' } })).json()`. For a bug, reproduce it **before** fixing (say so if it doesn't reproduce: that is a finding too), fix, then repeat the same steps.
4. **Add a smoke line** for anything new: each new screen gets a line, and each fix that could come back gets a `"text"` or `!"text"` check (use `!"..."` for privacy: one client's words on another client's screen, a hidden document on a client's screen).
5. **Stop the local app** when done: `node scripts/verify.mjs --stop` (or the plain run stops it by itself).
6. **Report in two or three lines**: PASS/FAIL with the screen count, what was reproduced or checked by hand and as whom, and anything left unverified (see Local-only gaps in the map). Never say "fixed" for something that was only read, not run.

## Finding the server error behind a 500

The local Worker's `console.error` lines are not in `dev.log`. While the app runs, read them from wrangler's local log store:

```bash
curl -s -X POST http://127.0.0.1:8791/cdn-cgi/local/explorer/api/local/observability/query -H 'Content-Type: application/json' -d '{"sql":"SELECT level, message FROM logs ORDER BY rowid DESC LIMIT 20"}'
```

## Rules

- Local only. The runner uses `--local --persist-to .wrangler/verify`; never point it, or a hand check, at hub-db or any production database, and never make test edits in production. To look at a real item for context, read it (SELECT) and reproduce it with fake data.
- Fake data only in seeds and smoke lines: the repo is public. example.org emails, made-up names.
- Don't weaken sign-in to make a check pass. The stand-in sign-in (`?as=`, `HUB_DEV=1`) exists only on localhost.
- Browser pane refs go stale when the page redraws (the hub refreshes itself): run `find` and the click in one batch.
- If the map was wrong or missing a route, fix the map in the same change. Lessons about the runner go in the kit README's Lessons.
