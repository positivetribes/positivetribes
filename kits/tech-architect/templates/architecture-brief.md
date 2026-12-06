# Architecture brief: <client> – <build> (<YYYY-MM-DD>)

Saved as `~/Projects/<Client>/notes/<YYYY-MM-DD>-architecture-<build>.md`. Internal: not for clients as written (a client-facing summary goes in the proposal's Google Doc in plain words). No personal data.

## Outcome
<What the client gets and how it's measured: the value-map hypothesis and metric, with baseline.>

## Options considered
| Option | Shape | Reuses | Running cost / month | Effort | Risks | Lock-in |
|---|---|---|---|---|---|---|

**Recommended:** <option>, because <one paragraph>.

## Components
| Component | Runs on | Owns | Notes |
|---|---|---|---|

## Data
- Systems of record: <kind of data → system>
- Tables: <name: purpose, key, client_id?, indexes>
- Personal or sensitive data: <what, why, where, who sees it, retention>

## Integrations
| With | Direction | Frequency | When it's down | Credentials | Failure alert |
|---|---|---|---|---|---|

## Access and security
- Public: <routes and why>
- Behind Access: <routes>
- Own auth: <routes, rate limits, session length>
- Hand to security-reviewer: <files or routes>

## Running it
- Backups and restore test: <…>
- Monitoring: <…>
- Environments and deploy: <…>

## Cost and effort
| Line | Range | Label |
|---|---|---|
| Build effort, phase 1 | <days> | Estimate |
| Hosting / month | <$> | Estimate |
| Licenses and APIs / month | <$> | Fact / Estimate |

## Scale
<Realistic three-year size; first limit; what changes then.>

## Reuse
- Uses: <kits, other builds>
- Leaves behind: <reusable piece, config kept separate>

## Decisions
<Decision records, one per significant choice.>

## Open questions
<For Eric, the client (as hub `question` items), or another agent.>
