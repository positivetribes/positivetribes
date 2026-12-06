# Technical Architect kit

The Technical Architect decides how a solution should be built before it is priced or started: build, buy or configure; the data model and systems of record; integrations; security shape; running cost; scale; and what to reuse. It is one of the four specialists in the Positive Tribes practice. The CSVO is the entry point and decides whether the work is worth doing. The Design Director owns how it looks and feels. The main session builds. QA agents check it. Portable: no client is named here, and the public repo never holds client data.

## Pieces

| File | What |
|---|---|
| `../agents/agents/tech-architect.md` | The agent (Opus, read-only). Modes: assess, design, review. Symlinked to `~/.claude/agents/`. |
| `skill/SKILL.md` | The `/architect` command. Runs the agent, saves the brief, files decision records, applies hand-offs. Symlinked to `~/.claude/skills/architect`. |
| `standards.md` | The standard stack, data, integrations, security, AI, cost, scale, reuse and supportability rules. |
| `checklist.md` | The 21 lines every design covers and every review checks. |
| `templates/architecture-brief.md` | The brief a design or assessment produces. |
| `templates/decision-record.md` | One record per significant decision. |

## Where it sits in the practice

1. **CSVO first:** `/csvo discover` and `diagnose` find the problem worth solving and its value measure.
2. **Architect:** `/architect design <client> <build>` turns the chosen opportunity into options, a recommendation, an effort range and a running-cost range.
3. **CSVO again:** `/csvo case` uses the architect's cost and effort ranges; `challenge` red-teams the proposal; then the `proposal-checker`.
4. **Design Director:** direction and `DESIGN.md` before UI is built. Design changes that affect the architecture come back as a "Hand to: tech-architect" line, and the reverse.
5. **Build:** the main session builds against the brief and the requirements file.
6. **QA:** `security-reviewer`, `requirements-drift` (including the success measures), `design-director` review. `/architect review` at phase end or when a change touches the architecture.

Specialists don't report up a chain. Each report ends with a **Hand to** section, and the main session passes those items to the named agent or role in the same task. When two disagree, standing rules win and the point goes to Eric as a **Needs Eric** item.

## Where outputs go

- Briefs: `~/Projects/<Client>/notes/<YYYY-MM-DD>-architecture-<build>.md` (no personal data).
- Accepted decision records: the project repo's `docs/decisions.md`.
- Effort and cost ranges: into the client's `notes/value-map.md` and the CSVO's business case.
- Reusable pieces: the Productization Strategy doc's Build inventory (the main session edits it).

## Install on a new machine

```
ln -s ~/Projects/PositiveTribes/kits/agents/agents/tech-architect.md ~/.claude/agents/tech-architect.md
ln -s ~/Projects/PositiveTribes/kits/tech-architect/skill ~/.claude/skills/architect
```

## Keeping it sharp

When a design missed a cost, a limit or a reusable piece, or over-engineered something, add a dated line to the agent's **Lessons**. When a lesson holds for every build, move it into `standards.md` or `checklist.md`. Each quarter, compare estimated running costs and effort with actuals and tighten the guidance where estimates ran high or low.
