# Design Director kit

A reusable design authority for every project: the `design-director` agent judges design and UX against written principles, using **real rendered screens**, and returns ranked fixes with exact values. Portable: no framework or stack assumptions; each project keeps its own `DESIGN.md`.

## Pieces

| File | What |
|---|---|
| `../agents/agents/design-director.md` | The agent (Opus, read-only). Modes: Direction, Spec, Review. Symlinked to `~/.claude/agents/`. |
| `skill/SKILL.md` | The `/design` command: renders, runs the agent, saves the report, applies fixes, re-reviews. Symlinked to `~/.claude/skills/design`. |
| `render.mjs` | No-dependency screenshots + audit through installed Chrome: 390/820/1440 wide, light/dark, fold + full page, and measured contrast, tap targets, font sizes, colors, overflow, headings, alt text, console errors. |
| `principles.md` | The ten principles with a test each, the "generic AI app" avoid list, taste rules. |
| `checklist.md` | The review checklist (12 sections). |
| `platforms.md` | iOS/iPadOS, macOS, web, responsive, PWA conventions with links to official sources. |
| `spec-template.md` | What a developer-ready spec contains. |
| `critique-examples.md` | Weak vs strong findings, an example review, how to push back on a brief. |
| `collaboration.md` | Who owns what (product, design, dev, QA, security) and the direction → spec → build → review loop. |
| `DESIGN.template.md` | Per-project design source of truth: audience, direction, tokens, components, decisions, review log. |
| `reviews/` | Screenshots and reports (git-ignored: may show client data, and this repo is public). |

## Use

- `/design review https://example.org/` (or a local dev URL), `/design direction`, `/design spec <screen>`.
- Just the screenshots: `node kits/design-director/render.mjs <url> --name home [--out dir] [--widths 390,1440] [--schemes light]` Add `--open '<selector>'` to open folded `<details>`, or `--click '<selector>'` to click once before each shot (a bell panel, menu or sheet: `--click '#bell'`).
- Install on a new machine: `ln -s ~/Projects/PositiveTribes/kits/agents/agents/design-director.md ~/.claude/agents/` and `ln -s ~/Projects/PositiveTribes/kits/design-director/skill ~/.claude/skills/design`.

## When it runs

Direction before building new UI; Review before merging a UI change that adds something new to the screen (a screen, panel or flow; layout, spacing, type or colour; a new component or a new use of one; meaning-carrying wording), before a client sees a PoC or release, and at each phase end. A change that only reuses a pattern already passed (the PR names it), a fix that restores the intended look, a copy fix or an invisible change skips the per-change review; the phase-end review covers them together. When unsure, review. Rule in `~/.claude/CLAUDE.md` (scope set 2026-12-09).

## Keeping it sharp

When it misses something or flags something harmless, add a dated line to the agent's **Lessons**. When a lesson is general (true for every project), move it into `principles.md` or `checklist.md`.
