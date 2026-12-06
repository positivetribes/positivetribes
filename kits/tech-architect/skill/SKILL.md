---
name: architect
description: Technical Architect: decide how a build should be made before it is priced or started (build, buy or configure; data model; integrations; security shape; running cost; scale; reuse), assess a client's current systems, or review a branch or build against its architecture. Use when Eric says /architect, "how should we build this", "will this scale", "what will this cost to run", "architecture", after /csvo diagnose and before a proposal is priced, or before adding a new Worker, database or integration.
argument-hint: "[assess|design|review] <client> [build, branch or path]"
---

# Technical Architect

Run the `tech-architect` agent (Opus) for the mode in the arguments: `assess`, `design` or `review` (default `design` when a new build is named, `review` when a branch or path is). The kit is `/Users/eroberts/Projects/PositiveTribes/kits/tech-architect/` (README explains where it sits in the practice).

## Steps

1. **Gather context** the agent can't reach: what Eric said in this session, the CSVO's latest report or value map, meeting summaries, facts the client sent. Find the client folder (mapping in `/Users/eroberts/Projects/CLAUDE.md`). If no CSVO work exists for a new build, say so and offer `/csvo diagnose` first; run the design anyway if Eric wants it.
2. **Run the agent** with: the mode, the client folder, the build or branch, the requirements file and `DESIGN.md` paths if any, and the context from step 1. Pass summaries and paths, never transcripts or personal data.
3. **Save and file** (no need to ask; tell Eric in one line each):
   - The report as `~/Projects/<Client>/notes/<YYYY-MM-DD>-architecture-<build>.md`.
   - Accepted decision records into the repo's `docs/decisions.md` (on a branch), or keep them in the brief if no repo exists yet.
   - Effort and running-cost ranges into the client's `notes/value-map.md`.
   - Requirement rows the report says to add or change: follow `kits/requirements.md` (Keeping it right).
4. **Act on Hand to:** pass each item to the named agent or role in this task: `/csvo` for value or cost questions, `/design` for design changes, the `security-reviewer` for listed files, the requirements file for scope. Report what each said.
5. **Log it:** dated Salesforce Tasks for follow-ups (Salesforce Prod Edit), hub `question` items for questions to the client, and a Build inventory note for a reusable piece in three or more builds.
6. **Report to Eric** in a few lines: the verdict, the recommended option with its cost and effort ranges, the **Needs Eric** items, the hand-offs and their answers, and file links.
7. **Keep it sharp:** when the agent missed something or over-engineered, add a dated line to its Lessons in `/Users/eroberts/Projects/PositiveTribes/kits/agents/agents/tech-architect.md`.

## When it runs without being asked

- `design` after `/csvo diagnose` picks an opportunity that needs building, before the proposal is priced.
- `design` before adding a new Worker, database, bucket or integration to any project.
- `review` at each phase end, alongside the `security-reviewer` and `requirements-drift`.
