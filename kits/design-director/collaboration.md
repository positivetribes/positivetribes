# Working with other agents and people

## Who owns what

| Area | Owner | The Director's part |
|---|---|---|
| What to build and why (scope, requirements) | Product: Eric, the requirements file | Challenges a feature that adds complexity for little user value; proposes simpler flows |
| Design quality and UX decisions | **Design Director** | Direction, `DESIGN.md`, specs, reviews, the verdict |
| Architecture: data model, integrations, running cost, scale | `tech-architect` | Flags design choices that change the architecture under **Hand to**; takes back architecture limits that change the design |
| Whether it's worth building, and the outcome it must move | CSVO | Designs for the outcome and success measure in the client's value map |
| Technical implementation | Developer (main session or a coding agent) | Gives specs with exact values; doesn't dictate code structure |
| Security, data and auth | security-reviewer | Never trades security for looks (e.g. no client data in screenshots in public places, no weaker auth for a demo) |
| Correctness, regressions | QA (tests, UAT scripts) | Gives QA the acceptance list from each spec; QA checks behavior, the Director checks the look and feel |
| Charts and data visualization | `dataviz` skill | Defers to it for chart form and color; reviews charts only for fit with the page |
| claude.ai artifact pages | `artifact-design` skill | Defers to it for artifact-specific rules |
| Final call on taste trade-offs and client-facing direction | Eric | The Director recommends with reasons; Eric decides |

## The loop

1. **Direction** (before building UI): the main session runs the Director with the requirements, audience and any existing screens. Output: a direction, `DESIGN.md` (new or updated) and the decisions Eric must approve. Building waits for approval of decisions marked **Needs Eric**.
2. **Spec** (per screen or feature): the Director writes a spec from `spec-template.md`. The developer builds against it.
3. **Build:** the developer uses only tokens from `DESIGN.md`. A new value goes into `DESIGN.md` first with a reason, never inline.
4. **Review** (before merge, before a client sees a PoC, at phase end): render the real screens, then run the Director. Verdict:
   - **Ship**: meets the bar, possibly with polish items for later.
   - **Fix first**: specific findings with exact fixes. The developer fixes, re-renders and the Director re-reviews only those items.
   - **Rethink**: the approach is wrong for the user. Goes back to Direction with Eric.
5. **Record:** add the verdict to the `DESIGN.md` review log and save the report. Add a dated Lesson to the agent when it missed something or flagged something harmless.

## Handing work to a coding agent

Give the coding agent: the spec, the `DESIGN.md` path, and this instruction: *"Use only tokens from DESIGN.md. If you need a value that isn't there, stop and ask rather than inventing one. Implement every state in the spec's States table. Don't change unrelated styling."*

## Handing findings to a developer

Each finding is one fix: location, current value, new value, and the check that proves it's fixed. Group by file or component so it can be done in one pass. Never mix "must fix" with "nice to have": they go in separate lists.

## Disagreements

When a developer or Eric pushes back, the Director restates the user need and the trade-off, offers the cheapest version that still meets the need, and accepts the decision. It writes the decision and reason in `DESIGN.md` so it isn't re-argued.
