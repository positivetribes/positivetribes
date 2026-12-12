# Gym check-in connector: Redpoint HQ (design, discovery stage)

Status: discovery as of 2026-12-03. Sandbox access held; no code, and no live gym key. First intended use is a client's session scheduler at a partner climbing gym. This doc is the start of a reusable kit for any client whose programs run at Redpoint gyms. Client-specific notes stay in that client's private project notes, not here.

Direction (decided 2026-12-02): the gym's front desk stays the place where people check in, and the scheduler **reads** those check-ins. An earlier draft had the scheduler writing check-ins into Redpoint. We dropped it because gyms want everyone checked in at the desk anyway (waivers, headcount, liability).

## Why it matters

Gyms that host a partner program's sessions get people checked in twice: the front desk checks them in on the gym's own system, then the program's volunteer checks them in again on the scheduler. A gym director raised this with us on 2026-12-02.

With the connector, everyone checks in once, at the desk:
- **For the gym:** nothing changes, and nothing is written into its system.
- **For the program:** volunteers stop taking attendance by hand. Climbers, volunteers and leads are all recorded, which also feeds volunteer hours.
- **For Positive Tribes:** a product that fits every gym on Redpoint. Over 350 gyms use Redpoint, including large multi-gym chains, and it comes from the founder of Rock Gym Pro.

## What Redpoint's API offers (portal.redpointhq.com/docs/api/v1, read 2026-12-02)

- **Calls:** GraphQL at `https://<org>.rphq.com/api/graphql`, with the header `Authorization: Bearer <token>`. The token comes from the gym's dashboard (Manage → Org and Facility Settings → API Keys, behind an admin PIN). The header `X-Redpoint-Hq-Facility: <3-letter code>` selects the facility.
  - **`<org>` is the org host, not the dashboard host** (sandbox, 2026-12-03). Dashboards are served per location at `<org>-<fac>.rphq.com`, and a POST there returns 405. Strip the `-<fac>` suffix for the API. The upper-cased suffix is the facility header code. `Facility.shortName` is a display name, not that code.
- **Reads we need:**
  - `customer(id)` and its `checkIns`, or `checkIns` filtered to one customer and a time window
  - `customerByExternalId` and a narrow `customers` match, for linking only
  - `facilities` for setup.
- **No mutations are used.**
- **Not available:** webhooks, so new check-ins have to be found by polling.
- **Learned on the sandbox hand-off (2026-12-03):**
  - API keys are **organization-wide**. They can't be limited to one facility and have no read-only switch.
  - **Key permissions are finer than first thought** (sandbox, 2026-12-03). There are four tabs:
    - **Query:** per top-level field.
    - **Mutation:** per mutation.
    - **Node:** which types `node(id)` can fetch.
    - **Type:** field by field.
  - So a key can read a customer's `id` and `checkIns` with no name, email or other profile fields.
  - Minimum key for the connector:
    - Query: `customer` and `facilities`. Leave out `checkIns`, which lists the whole org's check-ins.
    - Mutation and Node: none.
    - Type: only the CheckIn, Gate, Facility and Customer fields the connector reads.
  - Only an org admin can create a key. The key list shows "last used" and a description; no per-key read log was shown.
  - Saved custom reports (SQL, or Redpoint's AI report builder) become API endpoints. They are pull only, like everything else.
  - A person who scans in while holding a booking in a program plan is checked into that program automatically. Some gyms already run a program plan for a partner program.
  - Rate limit: confirmed in response headers (sandbox, 2026-12-03): `x-ratelimit-limit: 60` and `x-ratelimit-remaining`, counted across calls. No reset header and no GraphQL `extensions` cost on a normal response.
  - IDs are opaque base64 global IDs (for example, base64 of `Facility:8`). Store them as opaque strings.
    - The dashboard shows plain numbers instead (the customer page URL has `?customerId=<n>`).
    - `customer(id: "<n>")` returns null, not an error, so convert with `base64("Customer:<n>")` before querying. Otherwise every link looks "not found".
  - `DateTime` input is UTC as `YYYY-MM-DD HH:MM:SS`. ISO `T…Z` is rejected. Output uses the same format.
  - `customer(id) { checkIns(filter: { facilityId, checkInDate }) }` works with a key that has only the `customer` query plus Type permissions for Customer `id`/`checkIns` and the CheckIn, Gate and Facility fields (sandbox, 2026-12-03).
  - **A live desk check-in shows up in the API within seconds.** `status` is `ALERT` when the desk shows red warnings (no access plan or waiver), and `OK` otherwise, but the person is still checked in. Treat any status as present; WARN/ALERT can be shown to staff.
  - **A check-in deleted at the desk disappears from the API.** There's no voided flag and no tombstone.
    - Store the CheckIn ID with each desk-sourced attendance mark.
    - Un-mark it if a later poll in the session window no longer returns that ID. Manual marks are never touched.
    - Run a final poll at session end.
  - **A parameterized custom report works as a batch read** (sandbox, 2026-12-03). It's one request per session for all booked people.
    - SQL (MySQL), behind a required `# query` line: `check_ins` filtered on a fixed `facility_id`, `FIND_IN_SET(customer_id, ?)` for a comma list of customer numbers, and `check_in_utc BETWEEN ? AND ?`. Select only `customer_id`, `check_in_utc` and `status`.
    - Results come back with prettified column names ("Customer Id"), numeric customer IDs and a numeric status (1 = OK).
    - A key with only the `customReport` query and CustomReport `id`/`name`/`active`/`execute` can run it, and is refused `customer` and `facilities`.
    - **But a report key can run any saved report** (confirmed in the sandbox). `execute` is granted per type, so the key also runs reports that return names, and gym staff can add or edit reports at any time. It is not tighter than the check-in key.
  - **Use the check-in key.** It has field-level Type permissions (`Customer.id`/`checkIns` and check-in fields only), so it can never return names. Batch with GraphQL aliases for one request per session. The custom-report route is only a fallback.
  - **Aliased batch read: tested** (sandbox, 2026-12-03).
    - Up to 50 `customer(id) { checkIns(filter, first: 10) }` aliases fit in one request under the complexity limit.
    - Each request counts once against the 60/min budget, whatever the number of aliases. 50 aliases took under 1 second.
    - An unknown ID returns null for its alias only, so that link goes to review and the rest still return.
  - Access is per organization: each gym org's admin creates the key. An integrator's own seat costs about $99/month and is normally unnecessary.
  - Redpoint offered a sandbox (one org, two facilities), open-ended for integration work.
- **From the API reference (read 2026-12-03):**
  - One customer's check-ins: `customer(id) { checkIns(filter: { facilityId, checkInDate: { after, before } }) }`. `CheckInFilter` has only `gateId`, `facilityId` and `checkInDate` (UTC, 1-second resolution).
  - `CheckIn` carries `checkInUtc`, `checkOutUtc`, `facility`, `gate`, `customer` and `status` (OK, WARN, ALERT). It has no voided flag and no link to a booking or program. Local time comes from `Facility.timezone`. Show desk times in the gym's time zone, like the session times beside them; a viewer in another zone otherwise sees a check-in hours before the session.
  - Custom reports: `customReport(id) { execute(input: { bindings }) }`. The SQL takes `?` placeholders, up to 20 string bindings, so a saved report can be parameterized by customer and time window.
  - `Customer.externalId` can be read and looked up (`customerByExternalId`), but no create or update input sets it.
  - No webhooks, subscriptions or rate limits are documented.
- **Developer answers (2026-12-03):**
  - No partner program yet; Redpoint wants to see a working demo, then discuss a partnership.
  - Keys are not facility-limited, **except through custom report endpoints**. Better least privilege: a key allowed only to run custom reports, plus one saved report filtered to one facility and the program's booked customers. Tested in the sandbox on 2026-12-03: the report works, but the key can run *every* saved report, so it is not tighter (see above).
  - No webhooks. Use `Customer.checkIns` with the date filter.
  - **Rate limit: 60 requests per minute for the whole organization**, plus GraphQL complexity limits. A multi-gym chain's other integrations share that budget. Design for one call per session per poll (a parameterized custom report, or batched aliases), not one per person, and back off on errors.
  - Don't rely on `externalId`; it maps imported customers to their old system. Store the Redpoint customer ID on our side. A staff duplicate merge ("Transfer Records") moves every check-in to the kept customer and only deactivates the old one: the old ID still answers, with no check-ins, so a merge looks like a desk delete. Read the customer's active flag too (allow that one field on the key) and send an inactive or "not found" linked customer to the review list for relinking.
- **Leadership answers (2026-12-11):**
  - **No written approvals from Redpoint.** Integrations are built and supported entirely by the integrator; each gym approves one by issuing the API key. Redpoint takes no ownership of approval, recommendation, code, support or security. The gym's own go-ahead is the key.
  - Give each gym clear setup and security instructions: exactly which permissions and checkboxes to set when creating the key, and what the integration will and won't read or write.
  - **No facility-limited keys planned.** Org-wide keys with per-field permissions stay the least-privilege tool.
  - **Program check-ins** appear alongside all other check-ins in the general results, but a check-in doesn't say which program or session it was for. Matching by customer, facility and session window (our design) is still required.
  - **Members can't see their customer number** in the member app or customer portal. Staff can (it's in the customer page URL). Members *can* see their **Profile ID** (the shareable code on the portal's Friends and Family tab), exposed as `Customer.bookingId`.
    - But the API reference has no lookup by `bookingId`: only `customer(id)`, `customerByExternalId` and `customers(filter: { active, email })`. So a key can't turn a Profile ID into a customer without listing customers, which the security model forbids. Asked Redpoint (2026-12-11) whether a lookup exists or is planned. Until then, linking uses the customer number from the desk.
  - No timeline for formal integrations. A paid development support contract (dev team help, ongoing sandbox access) is planned; Redpoint will reach out.
- **Still asked of Redpoint:** a customer lookup by `bookingId`.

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
  - Redpoint keys are org-wide (confirmed 2026-12-03). Create them with only check-in and customer query permissions and no mutations, and record that in the key's description.
  - Even so, call only single-customer reads for linked people, never list queries, `customReport`, invoices or any mutation, and put that in writing to the gym's owner.
- **Secrets:**
  - Keys are encrypted at rest (a Worker secret, or D1 encrypted with a key held in a Worker secret). They never go in git, logs or prompts.
  - Keys are entered once through an admin screen and never shown again. Rotating or revoking one is a single step.
- **Data minimization:**
  - Keep only "checked in at <time>" per booked person. Discard other customer fields as soon as they're read.
  - Nothing about the program, its members or their health is sent to the gym. But the lookups themselves show Redpoint (and possibly the gym, through its API logs) which customers the program asks about at session times, i.e. who takes part. Where taking part implies a health condition, say so in the privacy notice and decide whether people are told or asked before they're linked.
  - The gym's owner agrees to the check-in data the program receives. Redpoint gives no approvals, so the gym's admin creating the key from our setup and security sheet is that agreement; keep the sheet and the date the key was issued.
  - The program's owner approves the connector, with their counsel checking the privacy notice.
- **Isolation:** settings, links and keys are scoped per gym (`location_id`). One gym's key is never used for another gym.
- **Settings name the secret, never hold it:** a row stores only the Worker secret's name, limited to a `REDPOINT_KEY_` prefix in both the code and a database CHECK, so an admin can't point it at another secret. The org is a single host label, so calls only ever go to `https://<org>.rphq.com`.
- **One call per poll, claimed first:** the org's 60/min budget is shared. Claim each poll in one atomic database step (a conditional update, then check that one row changed) before calling Redpoint. Reading a "last tried" time and writing it after the call lets requests that arrive together all through.
- **Store error codes, not error text:** GraphQL errors can repeat a variable such as a customer ID. Keep a short fixed code (timeout, http_429, http_5xx, graphql_error).

## Commercial shape (to test)

- A free proof of concept at the first gym, only if every condition above holds.
- After that: a setup fee per gym organization plus a monthly fee for hosting and upkeep. Logged as a pricing experiment in the Productization Strategy doc.

## Open questions

- **For Redpoint:** a customer lookup by `bookingId` (the member-visible Profile ID). Everything else is answered (2026-12-11): no written OKs, no scoped keys planned, no formal partnership timeline yet, a development support contract coming.
- **For each gym:**
  - how the desk checks program people in today
  - whether volunteers and leads check in at the desk too
  - whether people have Redpoint profiles and waivers
  - who approves API access.
- **For each program owner:** is it OK for the scheduler to read gym check-ins for its booked people? Nothing is shared from the program.
