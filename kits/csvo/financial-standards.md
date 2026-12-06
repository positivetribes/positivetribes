# Financial analysis standards

A business case is a decision tool, not a sales prop. It should survive a skeptical treasurer.

## Rules for every number

1. Label it: Fact, Assumption, Estimate or Hypothesis (`principles.md`). Cite the source and date for facts.
2. Show the arithmetic for every estimate, in a line the client can check.
3. Give ranges (low / likely / high), not single points, for anything estimated.
4. Use the client's real costs as soon as they exist; replace estimates everywhere in the same task.
5. Count all costs: build, running (hosting, licenses, Care plan), the client's own staff time (data cleanup, testing, training), switching (contract overlap, notice periods, migration), and retirement of the old tool.
6. Count benefits only when they're realized: freed hours only count if they're used; cancelled tools only save money after the notice period.
7. Round sensibly. "$12,340" implies precision the model doesn't have; "about $12,000 a year" is honest.
8. State the period (year 1, 3 years, 5 years) and whether amounts are per year or total.

## Core measures

| Measure | Formula | Use it for |
|---|---|---|
| **Net annual benefit** | Annual benefits − annual running costs | The headline for small decisions |
| **Payback period** | Upfront cost ÷ net annual benefit (or the month cumulative benefit passes cumulative cost) | Small organizations and boards: the most understood measure |
| **ROI** | (Total benefits − total costs) ÷ total costs, over a stated period | Comparing options over the same period |
| **TCO** | Upfront + running costs over N years (usually 3 or 5), including staff time and switching | Comparing tools or build vs buy |
| **NPV** | Σ (net cash flow in year t ÷ (1 + r)^t) − upfront cost | Multi-year or larger investments; say the discount rate |
| **IRR** | The rate at which NPV = 0 | Rarely needed for small clients; only when the client's finance team uses it |
| **Break-even** | The volume or date at which benefits equal costs | When the benefit depends on adoption or growth |

Discount rate: use the client's own if they have one; otherwise state an assumption (for example 5–8% for a nonprofit, the cost of capital for a business). For cases under three years and small sums, say discounting makes little difference and show simple payback.

## Risk adjustment

- **Probability-weight benefits:** benefit × likelihood it happens (state the likelihood as an assumption). Revenue and adoption gains usually deserve 50–80%, tool cancellations near 100% once the decision is made.
- **Sensitivity:** show what happens to payback if the biggest two assumptions are 30% worse. If the case flips, say so in the summary.
- **Scenarios:** low / likely / high. Lead with likely; never lead with high.
- **Ramp:** benefits rarely start on day one. Assume adoption ramps over the first months unless there's a reason not to.

## Capital vs operating spend

- Capex: a one-time build or purchase that creates a lasting asset. Opex: ongoing costs (subscriptions, hosting, support, Care plans).
- Small organizations often find opex easier to approve monthly but harder to cut later; boards and funders may treat them differently. Ask how the client budgets and match the case to it.
- Grants: some funders pay for one-time capacity building but not ongoing costs, or the reverse. Shape phases to fit the funding available, and say so.

## Nonprofit methods

- **Staff time:** value hours at the fully loaded cost (salary × 1.2–1.35 for benefits and taxes; Assumption unless the client gives it). Use real salaries only in aggregate and never in client-facing documents unless the client provided them for that purpose.
- **Volunteer time:** value with the published Independent Sector rate for the state and year (cite it), and only where volunteer hours are a real constraint.
- **Restricted vs unrestricted funds:** money saved in a restricted budget may not be free to spend elsewhere. Ask.
- **Mission outcomes:** report people served, cost per person served, or outcome measures the client already tracks. Use Social Return on Investment (SROI) only when the client or funder asks; it's easy to overstate.
- **Theory of change / logic model:** link the technology to activities, outputs and outcomes the client already reports to funders. It makes the case in their language.

## Commercial clients

Add: gross margin impact, customer lifetime value and acquisition cost when revenue levers are in play, and working-capital effects if timing of cash matters. Respect their finance team's model if they have one.

## Common mistakes

- Using estimated tool costs when the client could have sent the invoices. Ask early, before the proposal.
- Counting the full price of a tool as saved when only part of it is replaced, or when its contract runs another year.
- Starting every saving in "year 1". Each saving starts at that tool's renewal or notice date after the replacement is live; if launch could slip past a renewal, show the case both ways.
- Crediting the work with a saving that would happen anyway (a program ending, a tool the client was already dropping). Compare against "do nothing" and count only the difference.
- Quoting the most favorable build price from a range in the headline case. Use the likely price and show the range.
- Counting freed hours as cash.
- Leaving out the client's own staff time and the cost of running two systems during the switch.
- A savings total that differs between the summary, the table and the email. One source of numbers; every document reads from it.
- Presenting a 5-year total as the headline when the decision horizon is one budget year.
- Forgetting running costs that rise (per-user licenses as the team grows, usage-based pricing).

## Presenting the case

Lead with the answer: "Retiring two tools saves about $12,000 a year after running costs; the build pays for itself in under two years." Then the table (low / likely / high), the key assumptions, the risks, and what would change the answer. Use `templates/business-case.md`.
