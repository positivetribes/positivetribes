# Salesforce and enterprise platforms

Get full value from what the client already owns before recommending more spend. Salesforce rewards good configuration and punishes customization nobody maintains.

## Assessment checklist

Work through what's relevant; most small orgs need sections 1–5 only.

### 1. Fit and edition
- Which org edition and clouds: Sales Cloud, Service Cloud, Experience Cloud, Nonprofit Cloud (the newer Agentforce Nonprofit / industry data model) or NPSP (the older managed package on Sales Cloud)?
- Is the platform the right size for the organization? A five-person nonprofit using 10% of Salesforce, paying for an admin consultant, may be better served by a simpler tool, or by a cleaner Salesforce setup. Say which.
- NPSP orgs: note Salesforce's direction is the new Nonprofit Cloud; migration is a re-implementation, not an upgrade. Recommend it only when there's a business reason (features they need, end-of-life timing), not because it's newer.

### 2. Licensing and TCO
- Licenses owned vs active users; inactive users holding paid licenses.
- Nonprofits: Power of Us program (free licenses for eligible nonprofits; check the current number and terms at salesforce.org) and nonprofit discounts on additional licenses and products.
- Add-ons and AppExchange apps: cost, who uses them, renewal dates.
- True annual cost: licenses + apps + admin/consultant time + integrations. Compare with alternatives on 5-year TCO (`financial-standards.md`).

### 3. Data architecture
- Data model: standard objects used as intended, or custom objects duplicating standard ones?
- Duplicates (contacts, accounts/households), matching and duplicate rules.
- Data quality: required fields, picklist hygiene, ownership of quality.
- Single source of truth: what else holds the same people or money, and how do they sync?

### 4. Automation
- Flows, Process Builder and Workflow Rules (the last two are retired: migrate to Flow), Apex triggers. Count them, find overlaps and silent failures.
- Which manual tasks could a simple Flow remove? These are often the fastest wins.
- Error handling: who gets told when automation fails?

### 5. Reporting and adoption
- Do leaders get the numbers they need from Salesforce, or from exports into spreadsheets?
- Login frequency by user; features bought but unused. Low adoption is usually a process or training problem, not a platform problem.

### 6. Integration
- Email, forms, payments, fundraising and event tools, accounting, marketing. Native connectors vs middleware vs custom code.
- API limits, sync direction and conflict rules, and who owns each integration.

### 7. Experience Cloud
- Portals for members, volunteers, partners or customers: login licenses cost, adoption, and whether a lighter web app would serve them better.

### 8. AI and Agentforce
- Apply the AI test (`technology-strategy.md`). Agentforce and Einstein features carry their own pricing (often usage-based); model it before recommending.
- Data readiness first: AI on messy CRM data gives confident wrong answers.
- Start with a narrow, high-volume, reviewable use (case summaries, email drafts, duplicate detection).

### 9. Technical debt
- Unused fields, objects, reports, page layouts, profiles; Apex without tests or owners; hard-coded IDs; old managed packages.
- Security: profiles and permission sets with too much access, admin users who left, MFA, sharing model.

### 10. Governance and scalability
- Who can change the org (admins, consultants), sandbox and release process, documentation, change log.
- What breaks at 2× the users or records (limits, storage, license cost)?

## Configure vs customize

Prefer, in order: standard features → declarative configuration (fields, Flow, reports) → AppExchange app → custom code. Custom Apex or LWC needs a named owner, tests and a reason a declarative option won't do.

## Typical value findings

- Paid licenses for inactive users (cost lever, immediate).
- Manual data entry that a Flow or a native integration removes (capacity).
- Board reports built by hand monthly that a dashboard replaces (capacity, decision quality).
- Duplicates that distort donor counts and cause double mailings (revenue, experience).
- Lapsed-donor or renewal follow-up that isn't automated (revenue).
- An expensive platform used like a spreadsheet: either invest in using it properly or move to something lighter (cost).

## Positive Tribes context

Positive Tribes' own Salesforce is its source of truth; clients may or may not use Salesforce. Offer a Salesforce health review only to clients whose records are in Salesforce (proposal kit rule). For our own org's hygiene, use the `salesforce-hygiene` agent, not this checklist.
