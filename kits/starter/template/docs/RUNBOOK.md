# Runbook: __APP__ (__CLIENT__)

How to keep __APP__ running without Positive Tribes. This file exists because of the code-release term in every Positive Tribes agreement: if Positive Tribes closes, or can no longer run __CLIENT__'s tools and hasn't arranged a replacement within 60 days, __CLIENT__ gets this code and this runbook, so a developer can host it and change it for __CLIENT__'s own use.

Rules for this file:
- Secrets appear **by name only**, never their values.
- No personal data: no names, emails or phone numbers of real people.
- Keep it current. A change to deploys, secrets, schedules, domains or sign-in updates this file in the same pull request.
- A production deploy (`npm run deploy`) is refused while any fill-in marker below remains (`scripts/predeploy.mjs`).

Last checked: FILL IN AT LAUNCH (date, and who checked it by following this file)

## What it is

FILL IN AT LAUNCH: one paragraph on what the tool does, who uses it (by role, such as "volunteers" or "office staff"), and what would stop if it were down.

## Where it runs

| Piece | Value |
|---|---|
| Hosting | Cloudflare Workers, Worker `__APP__` (staging: `__APP__-staging`) |
| Address | https://__DOMAIN__ (staging: https://staging-__DOMAIN__) |
| Database | Cloudflare D1, `__APP__-db` (staging: `__APP__-staging-db`), binding `DB` |
| Sign-in | Cloudflare Access, team `positivetribes.cloudflareaccess.com`: one Access app for each address. The Worker checks the Access token itself (`src/access.js`). |
| Email | Resend, from `noreply@positivetribes.org`, only if the app sends email |
| Code | FILL IN AT LAUNCH: repository address and main branch |
| Cloudflare account | FILL IN AT LAUNCH: the account's name (never a login) and who can grant access to it |

When the code is released, the new owner moves these to their own Cloudflare account and domain. See "Moving it" below.

## Secrets (names only)

| Name | What it's for | Where it's set | How to replace it |
|---|---|---|---|
| `RESEND_API_KEY` | Sending email (only if the app sends email) | `npx wrangler secret put RESEND_API_KEY` | Make a new key in Resend, put it, then delete the old key |
| FILL IN AT LAUNCH: any other secret, or "none" | | | |

Non-secret settings (`ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, `MAIL_FROM`, `ENVIRONMENT`) live in `wrangler.jsonc`.

## Everyday commands

    npm install
    npm test && npm run check      # the rules as tests, and the hard checks
    npm run verify                 # run it locally on fake data and check every screen
    npm run deploy                 # deploy production (runs the tests, checks and predeploy first)
    npx wrangler deploy --env staging
    npx wrangler tail __APP__      # live logs (no personal data is logged)

## Database changes

- Every schema change is a new numbered file in `migrations/`. Never edit one that has already run.
- Apply it to staging first: `npx wrangler d1 migrations apply __APP__-staging-db --remote --env staging`
- Then apply it to production: `npx wrangler d1 migrations apply __APP__-db --remote`
- Never test against the production database.

## Backups and restore

- **D1 Time Travel:** Cloudflare keeps point-in-time history of the database. To restore it: `npx wrangler d1 time-travel restore __APP__-db --timestamp=<ISO time>`. Try it on staging first.
- **Nightly export:** FILL IN AT LAUNCH: where it goes (for example, Positive Tribes' backup Worker to R2), how long it's kept, and how to load one into a fresh database.
- **Last restore test:** FILL IN AT LAUNCH (date). Repeat it each year on the plan's anniversary.

## Scheduled jobs

FILL IN AT LAUNCH: each cron in `wrangler.jsonc`, what it does, and what to do if it fails. Write "none" if there are no scheduled jobs.

## Monitoring

- **Uptime check:** FILL IN AT LAUNCH (the status page check name; Positive Tribes adds every tool to `status/src/config.js` at launch)
- **Heartbeats** for scheduled jobs: FILL IN AT LAUNCH (Healthchecks check names, or "none")
- **Who gets alerts:** FILL IN AT LAUNCH (a role or a shared address, not a person's email)

## If it's down

1. Check https://www.cloudflarestatus.com for a Cloudflare outage.
2. Run `npx wrangler tail __APP__` and load the page: look for errors.
3. If a deploy broke it, roll back: `npx wrangler rollback` (go back to the previous version), then fix it on a branch.
4. If sign-in fails for everyone, check the Access app for __DOMAIN__ and that `ACCESS_AUD` in `wrangler.jsonc` matches it.
5. If data looks wrong, stop. Don't edit the database by hand. Restore it to a copy first (see Backups and restore) and compare.

## Moving it (when the code is released)

1. Create a Cloudflare account for __CLIENT__ (or the new developer) and add the domain.
2. Create both D1 databases, apply `migrations/` to each, and put the new ids in `wrangler.jsonc`.
3. Export the data from the old database (`npx wrangler d1 export __APP__-db --remote --output=data.sql`) and import it into the new one. Positive Tribes sends this export under the agreement's data terms.
4. Create the Access apps for the new addresses, update `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`, and set each secret again.
5. Deploy, check every screen with `npm run verify` and by hand, then point the domain at the new Worker.
6. FILL IN AT LAUNCH: anything specific to this tool (integrations, webhooks, a CRM connection to re-authorize)

The code stays under the license in the agreement: __CLIENT__ may host, use and change it for its own organization, but may not resell or redistribute it.
