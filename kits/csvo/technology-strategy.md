# Technology strategy

Judge technology by the business outcome it buys, the total cost to own it, and whether the client can run it. Trends are not reasons.

## Order of options

Consider them in this order and stop at the first that reaches the outcome:

1. **Change the process** (remove a step, a hand-off, a report nobody reads).
2. **Use what they already own** (unused features, settings, licenses already paid for).
3. **Configure** an existing platform (fields, flows, reports, integrations it supports).
4. **Buy** a focused tool (check TCO, lock-in, data export, the vendor's health).
5. **Build** (only when the need is core, specific and stable, or buying is clearly worse over five years).

Retiring a tool counts as an option. Fewer systems usually beats a better system.

## Build vs buy vs configure

| Question | Points to buy/configure | Points to build |
|---|---|---|
| Is this a common need (CRM, email, payments, accounting)? | Yes | No, it's specific to how they create value |
| Does a tool fit 80% without heavy customization? | Yes | No |
| Who maintains it? | The vendor | Us, under a Care plan, and the client accepts that |
| 5-year TCO | Lower | Lower once license growth and workarounds are counted |
| Data ownership and exit | Clean export exists | Lock-in risk is high, or data is sensitive |
| Speed to value | Days–weeks | Weeks, but a PoC can show it first |

For Positive Tribes builds, the standard stack is Cloudflare Workers with D1; a build that becomes a reusable kit lowers cost for the next client (Productization Strategy).

## The AI test

Recommend AI only when all are true:

1. The outcome is worth having without AI (the AI is a means, not the point).
2. AI does it measurably better, faster or cheaper than rules, a form or a person, at this client's volume.
3. Errors are tolerable or a person checks the result before it matters (the default for anything client-facing, financial or about people).
4. The data it needs exists, is clean enough, and may be sent to a model under the client's privacy rules (no health, children's or donor-sensitive data without explicit approval and a safe design).
5. The running cost is known and capped.

Good small-organization uses: sorting and summarizing incoming requests, drafting replies a person approves, extracting fields from documents, finding duplicates, writing first drafts of reports. Weak ones: chatbots with no knowledge base, "AI strategy" without a process to change, anything that decides about people without review.

## Enterprise architecture, scaled down

- **Capability map:** list what the organization must do (raise money, serve people, manage volunteers, report, pay bills), then which system does each. Gaps and overlaps show up immediately.
- **System of record:** one home per kind of data (people, money, programs). Everything else reads or syncs from it.
- **Integration:** prefer the platform's native connectors, then a scheduled sync, then a custom integration. Every integration is a running cost; count it.
- **Data strategy:** define the few numbers leadership needs, where each comes from, and who owns its quality. Dashboards come after definitions.
- **Cloud:** small organizations should rarely run servers. Prefer managed services with clear exit paths.

## Technical debt and modernization

- Inventory: custom code nobody understands, automations that break silently, duplicated fields, unmaintained integrations, admin accounts of former staff.
- Rate each item by risk (what breaks, how badly) and drag (hours lost per month). Fix high-risk items first; fix drag only where it pays back.
- Modernize to remove a cost or risk, not because the technology is old.

## Governance

Proportionate to size: who approves new tools and spend, who owns each system, how access is granted and removed, how changes are tested, where documentation lives, and how often it is reviewed. One page is usually enough for a small nonprofit.

## Security and privacy

Every recommendation is secure by default: least privilege, no shared accounts, offboarding, backups that are tested, sensitive data minimized and kept where the client can control it. Never trade security for speed or cost; if a cheaper option is weaker, say so and price the secure one. Defer code-level review to the `security-reviewer` agent.

## Investment prioritization

Rank technology investments with the scoring in `value-framework.md`, then build a roadmap (`templates/roadmap.md`) in three horizons:

- **Now (0–3 months):** quick wins and risk fixes.
- **Next (3–12 months):** the core change that delivers most of the value.
- **Later (12+ months):** options that depend on the core change working. Revisit before committing.
