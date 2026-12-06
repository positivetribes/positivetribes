# Working with other agents, kits and people

## Who owns what

| Area | Owner | The CSVO's part |
|---|---|---|
| Whether the work is the right work, and what it's worth | **CSVO** | Discovery, diagnosis, options, value case, roadmap, challenge, account value |
| Final decisions, pricing, client relationship | Eric | The CSVO recommends with reasons; Eric decides |
| Proposal format and standing rules (header/footer, Care plan section, terms, signature, words clients mustn't see) | `proposal-checker` agent, proposal kits | Supplies the value case and recommendation content; doesn't recheck format |
| What was agreed and whether it's built | requirements file, `requirements-drift` agent | Value hypotheses and success metrics feed the requirements' acceptance checks |
| Salesforce records hygiene (ours) | `salesforce-hygiene` agent | Reads Salesforce for context; follow-ups it proposes become dated Tasks the main session writes |
| Reusable pieces, product candidates | `kit-scout` agent, Productization Strategy doc | Flags opportunities likely to repeat across clients |
| How it's built: build/buy/configure, data model, integrations, running cost, scale | `tech-architect` agent, `/architect` | Gives the outcome and success measure; uses the architect's effort and cost ranges in the business case; defers on how |
| Design and UX quality | `design-director` agent | Says what outcome a screen must serve; defers on how it looks |
| Security and privacy | `security-reviewer` agent | Never trades security for cost or speed; flags security risk as a value finding |
| Email quality before sending | `email-preflight` agent | Drafts the substance of a strategic email; preflight checks it |
| Charts | `dataviz` skill | Says what the chart must show; defers on form and color |
| Client logging | `/log-meeting`, `/log-received`, `/log-sent` | Uses their outputs (summaries, facts received) as evidence; updates the value map afterwards |

## The loop with a client

1. **Before the first meeting:** `/csvo discover <client>` → discovery brief; Eric's meeting outline is built from it.
2. **After the meeting:** `/log-meeting` files it; then `/csvo diagnose <client>` → opportunity assessment and an updated value map.
3. **PoC:** built free, aimed at the top-ranked opportunity.
4. **Proposal:** `/architect design` for options, effort and running cost → `/csvo case` for the business case → proposal drafted → `/csvo challenge` → fix → `proposal-checker` → send.
5. **Build:** requirements file carries the success metrics and baselines from the value map.
6. **After launch, quarterly on a Care plan:** `/csvo account <client>` → value delivered, next opportunities, dated Tasks.

## Hand-off rules

- Specialists collaborate directly; there's no chain of command. Every CSVO, tech-architect and design-director report ends with a **Hand to** section, and the main session passes each item to the named agent or role in the same task.

- Give subagents only what they need. Never pass transcripts, personal data or health data to the CSVO agent; give it summaries and file paths to notes that are already clean.
- The CSVO agent is read-only and returns a report; the main session writes files, Salesforce Tasks, hub items and Google Docs.
- When the CSVO and another agent disagree (for example, the proposal-checker requires a section the CSVO thinks distracts from the value story), the standing rule wins and the CSVO's point goes to Eric as a "Needs Eric" item.
