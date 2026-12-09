# Requirements file (standard for every client project)

**Rule:** every client project gets a requirements file the day its Opportunity is Closed Won. It is the one source of truth for what we agreed to build and the acceptance checklist for each phase. Proposals, hub items, prototypes, test scripts and estimates all point back to it.

**Exception:** a tiny scope (one page, a one-week fix) doesn't need a file. Put a short numbered list inside the proposal and say so in the hub card.

## Why
- A hub item, a prototype screen and a proposal line can each say something different. The file is the one place they are checked against.
- It gives estimates a place to start (is it already in scope? already built?), and acceptance tests a list to cover.
- Money and scope arguments get settled by a dated row, not by memory.

## Where it lives
`docs/requirements.md` in the project's repo (for a project with several parts, one file per part, e.g. `docs/fundraising-requirements.md`). Pick a short ID prefix per file (`R`, `F`, ...). Code, migrations and tests cite the IDs in comments.

## Layout
One table per area. Columns: `ID | Requirement (in the client's words) | Source | Phase | Prototype | Hub` (add a `Status` column once building starts).
- **Source:** where it came from (email, call date, proposal, hub item number).
- **Hub:** the hub item number, so one search finds both.
- A section **Proposed, not decided** for asks nobody has accepted. They get no ID until the client decides, and are then priced as a change (hub estimate).
- A section **Not included** so scope questions have a written answer.
- A **Timeline** block with the agreed dates.
- A **Success measures** section: the outcomes the client is paying for, copied from the client's `notes/value-map.md` (the CSVO sets them). Columns: `ID | Outcome | Metric | Baseline | Target | Measured when | Phase`. Use the prefix `M` (M1, M2). Every phase that ships to users has at least one row with a date to measure it, and the measurement becomes a dated Salesforce Task. Results go back into the value map, and the quarterly `/csvo account` review reads them. No personal data: counts, rates, hours and money only.

## Keeping it right
When a client or Eric adds, changes or drops something, work through this list in the same task and tell Eric in one line what was updated:
1. The requirements file (new or amended row).
2. The hub item (phase, tier, answer).
3. The prototype, if screens or wording change.
4. UAT scripts or the acceptance tests doc (format in `kits/uat-script.md`: checkbox steps with a small test.step number; renumber a test when its steps change).
5. A dated Salesforce Task for any follow-up, plus a status-log entry. If price or scope changes, flag it to Eric before anything reaches the client.
6. Run the check: `node kits/requirements/check-requirements.mjs --file docs/requirements.md --prefix R` from the repo root (copy the script into the repo's `scripts/`). It fails on an ID cited in code that has no row. Run it before every phase sign-off.

## Seeding a new project
Copy UEP's `scheduler/docs/requirements.md` structure. Start from the signed proposal and the hub's accepted items (one row each), keeping the client's own wording.

## Hub copy

The hub keeps a read-only copy of each project's requirements for the Map and Timeline. After any change, run `node ~/Projects/PositiveTribes/hub/scripts/requirements-sync.mjs --apply` from the client repo root. It needs `docs/requirements-sync.json` (client slug, and per hub project slug its file and ID prefix); see `hub/CLAUDE.md` (Requirements).

To make it automatic (do this once per client repo on GitHub):

1. Add `"branch": "<latest phase branch>"` to `docs/requirements-sync.json`, and move it on when a later phase branch (or `main`) becomes the latest.
2. Copy `kits/requirements/requirements-push.mjs` to `scripts/` and `kits/requirements/requirements-to-hub.yml` to `.github/workflows/`.
3. Eric: in Zero Trust, create an Access service token named `<client> requirements to hub` and add it to the hub app's service-auth policy (the one the daily sync token uses). Put its Client ID and Secret in the repo's secrets `HUB_SYNC_CLIENT_ID` and `HUB_SYNC_CLIENT_SECRET` (`gh secret set`, typed by Eric, never pasted into a chat).
4. Add `<client id>.access=<client slug>` to `REQUIREMENTS_SYNC_TOKENS` in `hub/wrangler.jsonc` and deploy the hub. The token can then replace only that client's requirement rows, through one route, and read nothing.

Every push to that branch then replaces the hub copy; a failed run emails the repo owner. The manual script above still works (and is the way to force a cut of more than half the rows).
