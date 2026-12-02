# Gym check-in connector: Redpoint HQ (design, discovery stage)

Status: discovery as of 2026-12-02. No code, and no gym key held. First intended use is a client's session scheduler at a partner climbing gym. This doc is the start of a reusable kit for any client whose programs run at Redpoint gyms. Client-specific notes stay in that client's private project notes, not here.

Direction (decided 2026-12-02): the gym's front desk stays the place where people check in, and the scheduler **reads** those check-ins. An earlier draft had the scheduler writing check-ins into Redpoint. We dropped it because gyms want everyone checked in at the desk anyway (waivers, headcount, liability).

## Why it matters

Gyms that host a partner program's sessions get people checked in twice: the front desk checks them in on the gym's own system, then the program's volunteer checks them in again on the scheduler. A gym director raised this with us on 2026-12-02.

With the connector, everyone checks in once, at the desk:
- **For the gym:** nothing changes, and nothing is written into its system.
- **For the program:** volunteers stop taking attendance by hand. Climbers, volunteers and leads are all recorded, which also feeds volunteer hours.
- **For Positive Tribes:** a product that fits every gym on Redpoint. Over 350 gyms use Redpoint, including large multi-gym chains, and it comes from the founder of Rock Gym Pro.

## What Redpoint's API offers (portal.redpointhq.com/docs/api/v1, read 2026-12-02)

- **Calls:** GraphQL at `https://<org>.rphq.com/api/graphql`, with the header `Authorization: Bearer <token>`. The token comes from the gym's dashboard (Manage → Organization & Settings → API Keys). The header `X-Redpoint-Hq-Facility: <3-letter code>` selects the facility.
- **Reads we need:**
  - `customer(id)` and its `checkIns`, or `checkIns` filtered to one customer and a time window
  - `customerByExternalId` and a narrow `customers` match, for linking only
  - `facilities` for setup.
- **No mutations are used.**
- **Not available:** webhooks, so new check-ins have to be found by polling.
- **Unknown, asked of Redpoint 2026-12-02:**
  - whether a key can be read-only and limited to one facility (keys look org-wide)
  - the `CheckInFilter` fields, and whether webhooks are planned
  - rate limits, partner terms, a sandbox, and external IDs.

## Design

1. **Read-only, one way.** Data goes from Redpoint to the scheduler. The scheduler never writes to Redpoint and never imports the customer list.
2. **Link each person once, per gym.**
   - Match a scheduler person to their Redpoint customer by reference, then by email.
   - Unsure matches go to a review list for the program's staff. This is the same pattern as the scheduler's CRM contact sync.
   - Store only `(person_id, location_id, redpoint_customer_id)`.
3. **Poll narrowly.**
   - From about 30 minutes before a session to its end, every few minutes, read check-ins only for that session's booked, linked people at that facility.
   - A check-in inside the window marks them present, with the source recorded as the gym desk.
   - Never read the whole facility's check-ins.
4. **Keep a fallback.** The volunteer's own Check in button stays, for gyms without the connector, a desk outage, or an unlinked person. A desk check-in never overrides a manual undo.
5. **Report failures.**
   - Show "Gym sync paused" on the roster when Redpoint can't be reached, and stop marking people for that session.
   - Alert Positive Tribes after repeated failures.
   - Write every sync run to the audit log (counts only, no names).
6. **Keep it reusable.**
   - Put the connector in its own module (`src/connectors/redpoint.js`).
   - Keep per-gym settings as data: enabled, org subdomain, facility code, poll window.
   - The same interface can later back Gymdesk or Rock Gym Pro connectors.

## Security model (must hold before any key is accepted)

- **Least privilege:**
  - Prefer a read-only key limited to one facility, or a partner key.
  - With a broader key, call only single-customer reads for linked people, never list queries, `customReport`, invoices or any mutation, and put that in writing to the gym's owner.
- **Secrets:**
  - Keys are encrypted at rest (a Worker secret, or D1 encrypted with a key held in a Worker secret). They never go in git, logs or prompts.
  - Keys are entered once through an admin screen and never shown again. Rotating or revoking one is a single step.
- **Data minimization:**
  - Keep only "checked in at <time>" per booked person. Discard other customer fields as soon as they're read.
  - Nothing about the program, its members or their health ever goes to the gym.
  - The gym's owner agrees in writing to the check-in data the program receives.
  - The program's owner approves the connector, with their counsel checking the privacy notice.
- **Isolation:** settings, links and keys are scoped per gym (`location_id`). One gym's key is never used for another gym.

## Commercial shape (to test)

- A free proof of concept at the first gym, only if every condition above holds.
- After that: a setup fee per gym organization plus a monthly fee for hosting and upkeep. Logged as a pricing experiment in the Productization Strategy doc.

## Open questions

- **For Redpoint (asked 2026-12-02):** read-only and facility-limited keys, check-in filters, webhooks, rate limits, partner terms, external IDs. Redpoint replied the same day: they want to support the integration, their developers are reviewing these questions, and they offered a sandbox through a hand-off meeting (being scheduled).
- **For each gym:**
  - how the desk checks program people in today
  - whether volunteers and leads check in at the desk too
  - whether people have Redpoint profiles and waivers
  - who approves API access.
- **For each program owner:** is it OK for the scheduler to read gym check-ins for its booked people? Nothing is shared from the program.
