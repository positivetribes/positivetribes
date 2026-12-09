# __APP__ (__CLIENT__)

Built by Positive Tribes from the starter template (PositiveTribes/kits/starter). Cloudflare Worker `__APP__` with
D1 (`DB`), at __DOMAIN__, behind Cloudflare Access. Requirements: docs/requirements.md (the one source of truth for
what was agreed; copy PositiveTribes/kits/requirements.md the day the Opportunity is Closed Won).

## How it works

- **Sign-in:** Cloudflare Access protects __DOMAIN__. The Worker verifies the Access JWT itself (src/access.js) and
  looks the person up in `users` by the verified email. Locally, `APP_DEV=1` (command line only) on localhost
  accepts an `x-dev-email` header instead; it is ignored anywhere else.
- **Public routes:** `GET /health` only (the `PUBLIC` set in src/index.js).
- **Roles:** `pt` (Positive Tribes), `admin` (the client's lead), `member`. Checked on the server (src/users.js).
- **Client isolation:** every client-owned table has `client_id`, always from the signed-in user. Queries on those
  tables go through `forClient(env, user)` (src/db.js), written as a tagged template:
  ``db.all`SELECT ... FROM items WHERE client_id = ${CLIENT} AND id = ${id}` ``. Every `${}` is bound, never pasted
  into the SQL; `CLIENT` becomes the user's client id. Each table the SQL names needs its own `client_id = ${CLIENT}`
  in a WHERE or ON (`clients` uses `id = ${CLIENT}`); OR, NOT, UNION, upserts, comments, comma joins and client_id
  in SET are refused. Only src/db.js and src/users.js call `env.DB.prepare` (a test enforces it).
  The guard catches common slips; it is not a proof. It can't see an id from the request that points at another
  client's row (a foreign key such as `item_id`): look that row up in the same client first, or write
  ``INSERT ... SELECT ${CLIENT}, i.id FROM items i WHERE i.client_id = ${CLIENT} AND i.id = ${itemId}``.
- **Input:** JSON bodies through `readJson` (type and size checked before reading), uploads through `readUpload`
  (type, size and first bytes), state changes refused from other sites (`sameOrigin`). Output into HTML goes through
  `esc` (src/safe.js).
- **Email:** `emailUser(env, user, recipientId, {subject, text})` (src/mail.js) looks the recipient up by id inside
  the signed-in client and sends only when `ENVIRONMENT` is production (never with `APP_DEV`) and the client has
  `send_email = 1`. Never send to an address taken from a request. `RESEND_API_KEY` is a Worker secret.
  Local runs set `ENVIRONMENT=local`, so they can never send.
- **Logs:** `logError` records where and the error's name, never its message (it can carry personal data).
- **Staging:** `wrangler deploy --env staging` uses its own database, its own Access app and no crons.

## Rules (from Positive Tribes' standing rules)

- Security first. No secrets in code or config (`wrangler secret put`); `.dev.vars` stays git-ignored.
- Commit package-lock.json: CI installs with `npm ci`, so dependencies are exactly what was tested.
- Fake data only in tests, seeds and docs: example.org addresses, made-up names, never rows copied from production.
- Every new route gets a line in docs/feature-map.md and its smoke list, and a test in test/.
- One change per pull request: small and self-contained, so it reads in one sitting and reverts cleanly. A refactor and
  a feature go in separate PRs.
- Comments say why the code is this way, not who asked for it: "as discussed" or "Dana asked" fails the checks. Who
  and when go in the commit message or PR.
- Before calling a change done: `npm test`, `npm run check`, `npm run verify`. CI runs all three on every pull request.
- Before merging: the security-reviewer agent; before a client sees UI: the design-director (it writes DESIGN.md).
- docs/RUNBOOK.md is what the client gets under the code-release term if Positive Tribes can't run the tool. A change to
  deploys, secrets, schedules, domains or sign-in updates it in the same pull request. Secrets by name only, no personal data.

## Commands

    npm install
    npm test                  # the rules as tests
    npm run check             # Positive Tribes' hard checks (scripts/checks.mjs)
    npm run verify            # run it locally on fake data and check the smoke list
    npm run dev               # local copy at http://localhost:8787 (send x-dev-email to sign in)
    npm run deploy            # runs test and check first

## First-time setup (once per app)

1. `npx wrangler d1 create __APP__-db` and `npx wrangler d1 create __APP__-staging-db`; put the ids in wrangler.jsonc.
2. In Cloudflare Zero Trust, create an Access app for __DOMAIN__ (and staging-__DOMAIN__) with the client's people;
   put each app's AUD in wrangler.jsonc.
3. `npx wrangler d1 migrations apply __APP__-db --remote`, then add the client and its users.
4. If the app sends email: `npx wrangler secret put RESEND_API_KEY`, and set `send_email = 1` once the client agrees.
5. Before the first production deploy, fill in every `FILL IN AT LAUNCH` in docs/RUNBOOK.md (`npm run deploy` refuses
   while one is left), then check it by following it once.
