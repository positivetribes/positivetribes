# Starter template

A new client app that starts with Positive Tribes' rules already built in: Access sign-in verified in the Worker,
client isolation enforced by one query helper, roles checked on the server, input limits, same-origin state changes,
security headers, escaped output, email only from production, no personal data in logs, a staging copy on its own
database, and the checks, tests and local run that prove it, in CI from the first pull request.

## Start an app

    node kits/starter/new-app.mjs ~/Projects/<Client>/<app> --name <worker-name> --domain <host> --client "<Client name>"
    cd ~/Projects/<Client>/<app> && npm install && npm test && npm run check && npm run verify

Then follow "First-time setup" in the new app's CLAUDE.md. Run the tech-architect (`/architect design`) before
adding a Worker for a client, and the design-director (`/design direction`) before building its interface.

## What's in the template

| Piece | File | Rule it carries |
|---|---|---|
| Access sign-in | src/access.js | JWT checked in the Worker (signature, aud, issuer, exp, nbf); stand-in sign-in only on localhost with APP_DEV=1 from the command line |
| Users and roles | src/users.js | roles checked on the server |
| Client isolation | src/db.js | `forClient` is a tagged template: every value is bound, and SQL is refused unless each table it names filters on `client_id = ${CLIENT}` (no OR, NOT, UNION, upserts or client_id in SET). A guard against common slips, not a proof: ids from the request that point at other rows still need a same-client lookup; the client id always comes from the signed-in user. Only db.js and users.js may call `DB.prepare` (a test enforces it) |
| Input and output | src/safe.js | JSON and uploads size-checked before reading, upload bytes checked, cross-site posts refused, `esc` for HTML, `logError` without messages |
| Headers | src/http.js | CSP, frame-ancestors, nosniff, no-referrer, HSTS, no-store; no CORS |
| Email | src/mail.js | `emailUser` sends only to a person looked up by id inside the signed-in client, only from production (never with APP_DEV), only if the client opted in; no provider error text logged, no header injection |
| Config | wrangler.jsonc | workers_dev and preview addresses off; staging with its own database, Access app and no crons; no secrets in vars |
| Example feature | src/items.js, src/page.js | the pattern to copy: validate, scope, check role |
| Tests | test/app.test.mjs | each rule above as a test, on the real SQL (node:sqlite) |
| Hard checks | scripts/checks.mjs | copied from kits/checks when the app is made |
| Local run | scripts/verify.mjs, docs/feature-map.md | the app on fake data, every smoke line checked, including must-not-show text; `VERIFY_PORT` runs a second copy (another worktree) at the same time |
| CI | .github/workflows/checks.yml | rules, tests and local run on every pull request; actions pinned by SHA, read-only token |
| Notes | CLAUDE.md | how it works, the rules, commands and first-time setup |
| Runbook | docs/RUNBOOK.md | how to run the tool without Positive Tribes: what the client gets under the code-release term (care plan kit). Secrets by name only; `npm run deploy` refuses while a FILL IN AT LAUNCH marker is left |

## Keeping it current

wrangler is pinned (package.json) to the version the other Workers use. Its runtime refuses a `compatibility_date`
newer than it knows, so raise the two together.

When a build finds a better way to do one of these, change it here too, and add a test for it. Apps made earlier
don't update themselves: copy the change across by hand (or re-copy scripts/checks.mjs from kits/checks).
