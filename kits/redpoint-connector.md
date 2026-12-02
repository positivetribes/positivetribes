# Gym check-in connector: Redpoint HQ (design, discovery stage)

Status: discovery as of 2026-12-02. No code, and no gym key held. First intended use is a client's session scheduler at a partner climbing gym. This doc is the start of a reusable kit for any client whose programs run at Redpoint gyms. Client-specific notes stay in that client's private project notes, not here.

## Why it matters

Gyms that host a partner program's sessions check those climbers in twice: the program's volunteer checks them in on the scheduler, then the front desk checks them in again in the gym's own system. A gym director raised this with us on 2026-12-02.

The connector removes the second check-in:
- **For the gym:** desk time back at every session.
- **For the program:** a smoother arrival for climbers.
- **For Positive Tribes:** a product that fits every gym on Redpoint. Over 350 gyms use Redpoint, including large multi-gym chains, and it comes from the founder of Rock Gym Pro.

## What Redpoint's API offers (portal.redpointhq.com/docs/api/v1, read 2026-12-02)

- **Calls:** GraphQL at `https://<org>.rphq.com/api/graphql`, with the header `Authorization: Bearer <token>`. The token comes from the gym's dashboard (Manage → Organization & Settings → API Keys). The header `X-Redpoint-Hq-Facility: <3-letter code>` is required on every mutation.
- **Operations we need:**
  - `createCheckIn`, which takes a customer ID or barcode, including the climber's Redpoint QR
  - `customer` and `customerByExternalId` to look up a single customer
  - `gates` and `facilities` for setup.
- **Not available:** bookings, waivers and webhooks.
- **Unknown, asked of Redpoint 2026-12-02:**
  - whether keys can be scoped (they look org-wide)
  - whether there is a partner program, terms, a sandbox, or rate limits
  - whether `createCheckIn` applies check-in rules and needs a gate
  - how to set an external ID.

## Design

1. **One way only.** Data goes from the scheduler to Redpoint. The connector never imports Redpoint's customer list.
2. **Link each climber once, per gym.**
   - On the first visit, a lead or the desk scans the climber's Redpoint QR, or picks from a narrow name-plus-email match.
   - Store only `(person_id, location_id, redpoint_customer_id)`.
3. **Push on check-in.** When the scheduler checks a linked climber in, call `createCheckIn` with that gym's facility code (and gate, if Redpoint needs one). Undoing a check-in stays at the desk.
4. **Report failures.**
   - Show "Not sent to Redpoint" by the name.
   - Queue the push and retry it from the hourly cron.
   - Write every push and failure to the audit log.
5. **Keep it reusable.**
   - Put the connector in its own module (`src/connectors/redpoint.js`).
   - Keep per-gym settings as data: enabled, org subdomain, facility code, gate.
   - The same interface can later back Gymdesk or Rock Gym Pro connectors.

## Security model (must hold before any key is accepted)

- **Least privilege:**
  - Prefer a key scoped to one facility or to check-ins only, or a partner key.
  - With an org-wide key, call only `createCheckIn` and single-customer lookups, never list queries, `customReport` or invoices, and put that in writing to the gym's owner.
- **Secrets:**
  - Keys are encrypted at rest (a Worker secret, or D1 encrypted with a key held in a Worker secret). They never go in git, logs or prompts.
  - Keys are entered once through an admin screen and never shown again. Rotating or revoking one is a single step.
- **Health and personal data:**
  - Membership in some programs implies a health condition.
  - Never write a program tag, segment, note or custom attribute into the gym's system. The gym learns only that its own customer checked in.
  - The program's owner approves the connector, with their counsel checking the privacy notice.
- **Isolation:** settings, links and keys are scoped per gym (`location_id`). One gym's key is never used for another gym.

## Commercial shape (to test)

- A free proof of concept at the first gym, only if every condition above holds.
- After that: a setup fee per gym organization plus a monthly fee for hosting and upkeep. Logged as a pricing experiment in the Productization Strategy doc.

## Open questions

- **For Redpoint (asked 2026-12-02):** key scoping, partner terms, sandbox, rate limits, check-in rules, external ID.
- **For each gym:** how the desk checks program climbers in today, whether climbers have Redpoint profiles and waivers, and who approves API keys.
- **For each program owner:** is it OK to tell a gym's system that a linked climber checked in, with nothing else shared?
