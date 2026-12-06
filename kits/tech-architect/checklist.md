# Architecture checklist

Every design covers each line; a review checks each one that applies. Write "n/a" with a reason instead of skipping.

## Outcome and fit
1. The outcome and its success measure (from the value map or CSVO report) are named, and the design serves them.
2. The cheapest viable option was considered and rejected for a stated reason (or chosen).
3. It fits the client's money, maturity and staff: someone on their side can use it, and we can support it.

## Shape
4. Components, where each runs, and what each owns.
5. One system of record per kind of data; every sync named with direction and frequency.
6. Data model: tables, keys, indexes for the main queries, `client_id` on tables shared by several clients (n/a for a single-client database), migrations with unique numbers across open branches.
7. Standard stack, or a decision record for the departure.

## Security and privacy
8. What is public, what is behind Access, what has its own auth (and its rate limits).
9. Personal or sensitive data: what, why it's needed, where it's stored, who can see it, how long it's kept, and that it stays out of logs, prompts and screenshots.
10. Credentials: Worker secrets, least privilege, read-only where possible, and who rotates them.
10a. Every env var the code branches on is set in the Wrangler config per environment, and security guards fail closed when it's unset.
10b. The repo is private if it holds client names, addresses or wording.
11. Code-level items handed to the `security-reviewer` by file.

## Running it
12. Failure handling for each integration and scheduled job: jobs isolated so one failure doesn't skip the rest, each outcome recorded, and failures reach a person (ProblemIntake, email or status page).
13. Backups for every new database or bucket, and how a restore would be tested.
14. Monitoring: a health check or status entry the infra-auditor can see, including the last successful scheduled run.
15. Environments: local, preview or staging, production; how a deploy happens; the deploy check (`kits/agents/deploy-check.mjs`) in `predeploy`, running before migrations.

## Cost and scale
16. Monthly running cost as a labelled range, with its drivers.
17. Build effort as a range by phase.
18. The first scale limit and what changes when it's hit.

## Reuse
18a. Significant choices have decision records (vendored kit files, switched-off code kept, coupling to another Worker).
19. Kits and other builds reused.
20. What this build leaves behind as a reusable piece, with config and client data separated.

## Hand-offs
21. Design questions for the `design-director`, value or cost questions for the CSVO, security items for the `security-reviewer`, and requirement rows that need adding or changing.
