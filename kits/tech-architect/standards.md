# Architecture standards

What a Positive Tribes build looks like unless there is a strong, written reason otherwise. The `tech-architect` agent judges against this file; a decision record explains any departure.

## Order of options

Apply `../csvo/technology-strategy.md` first: change the process, use what the client already owns, configure, buy, and only then build. A build is right when the need is core to how the client creates value, specific, and stable, or when buying is clearly worse over five years.

## The standard stack

| Need | Default | Notes |
|---|---|---|
| App and API | Cloudflare Workers | One Worker per project; static assets served by the same Worker |
| Database | D1 | One database per project. Shared multi-client databases carry `client_id` on every row and filter on it in every query |
| Files | R2 | Private buckets; signed or Access-protected reads; never public by default |
| Background work | Cron Triggers, Queues | Each job runs in its own try/catch (or `Promise.allSettled`) so one failure doesn't skip the rest; each records its outcome and reports failure (the hub's ProblemIntake, email or the status page), never fails silently; the health check shows the last successful run |
| Internal access | Cloudflare Access | In front of every admin or staff screen; One-time PIN or the client's identity provider |
| Client and member sign-in | Access where possible; the app's own auth only with rate limits, hashed secrets and short sessions | Never a shared passcode on anything writable |
| Email | The project's existing sending route | Links `https://` only |
| CRM | The client's own system of record (Salesforce, Virtuous, …) | Sync to it; don't build a second CRM |
| Code | GitHub, a branch per change, PR for Eric to merge | Public repos hold no client names, data or secrets |

Departures need a decision record: what, why, the cost, and who supports it.

## Data

- One system of record per kind of data (people, money, programs, content). Everything else reads or syncs from it.
- Collect the least personal data that does the job. Health, children's and donor-sensitive data need Eric's explicit approval and a design that keeps them out of logs, prompts, emails and screenshots.
- Migrations are numbered files with unique numbers across every open branch (check the other branches before taking the next number); production data is never edited by hand.
- `client_id` isolation applies to databases shared by several clients. A single-client database is isolated by being separate: mark that line n/a.
- Backups: every D1 database and R2 bucket is in the nightly backup and the home-server copy (`kits/agents/README.md`, infra-auditor checks it). A design names its backup and how a restore is tested.

## Integrations

Prefer, in order: the platform's native connector, a scheduled sync, an event-driven sync, then custom real-time integration. For each integration write down: direction, frequency, what happens when the other side is down, idempotency (safe to re-run), who owns the credentials (Worker secrets, least privilege, read-only where possible), and how a failure reaches a person.

## Configuration

- Every non-secret env var the code branches on (`ENVIRONMENT`, `APP_URL`, feature flags) is set in the Wrangler config for each environment. A deploy replaces vars set in the dashboard, so a dashboard-only var silently disappears.
- A security guard must fail closed: if it depends on a var, an unset var means the safe behavior (e.g. treat unknown as production), never the permissive one.
- Logging stubs for email or SMS (used before a provider is set up) run only in previews, never log codes or message bodies in production, and production refuses to start that flow without a provider.
- Provider error text (Twilio, Resend and similar) can repeat the recipient's number or address: in production, log and store only the status and error code.

## Security

The global rules apply in full (least privilege, validated input at boundaries, parameterized queries, secrets only in Worker secrets, `client_id` isolation, no secrets or personal data in logs). Architecture-level checks: what is public and why, which routes write, who can reach each, what an attacker gets from one leaked credential, and rate limits on anything that takes a passcode or sends email. Code-level review is the `security-reviewer`'s job.

## AI in a build

Use the AI test in `../csvo/technology-strategy.md`. When AI is in: the smallest model that does the job, a person approves anything client-facing, a monthly spend cap, no personal data in prompts unless approved and designed for, and a non-AI fallback when the API is down.

## Cost

- State monthly running cost as a range with labels (Fact, Assumption, Estimate). Name the drivers: third-party licenses, per-use APIs (AI, SMS, maps, payments), email volume, storage growth.
- Hosting on the shared Cloudflare account is usually a small share of the total; licenses and per-use APIs usually dominate. Check current vendor pricing rather than quoting from memory.
- Every cost line must fit inside the client's Care plan or be billed to them visibly.

## Scale

Size for the client's realistic next three years (users, records, files, peak hour), not for a hypothetical. Name the first limit the design would hit and what changes then. Small organizations rarely need more than the standard stack.

## Reuse (productize as we build)

- Before designing a piece, check `PositiveTribes/kits/` and other client repos for one that exists. Reuse or extend it instead of writing a second one.
- Keep configuration and client data separate from code so the next client can reuse the piece.
- Copying a kit file into a client repo (vendoring) is fine for a small piece; record it in a decision record with the source and version, and say how drift is caught (a comment with the source commit, compared at each review). Prefer importing once a piece has three or more users.
- A piece now in three or more builds is a product candidate: say so, and the main session tells Eric and updates the Productization Strategy doc's Build inventory.

## Supportability

Positive Tribes supports what it builds on a Care plan. Favor code one person can understand in an afternoon: few dependencies, plain SQL, a `CLAUDE.md` in the repo that says how to run, test and deploy, and a status or health check the infra-auditor can see. Every deploy runs the deploy check first (`"predeploy": "node <path>/kits/agents/deploy-check.mjs"`, see `kits/agents/README.md`), before any migration is applied.

Client repos holding client names, staff addresses or client wording stay private (`gh repo view --json visibility`).
