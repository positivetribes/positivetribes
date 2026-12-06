# Design: <project name>

The design source of truth for this project. The Design Director writes it in Direction mode and reviews against it after that. Change it when a design decision changes, with the date and reason. Code reads its tokens from here (or from the file named under Tokens), never from one-off values.

## Audience and context
- Who: <primary users, their tech comfort, age range, accessibility needs>
- Where: <devices, setting (in the field, at a desk, on the go), how often>
- Main jobs: <1–3 tasks, in order of importance>
- Feel: <3 words, e.g. calm, trustworthy, warm — and what it must NOT feel like>

## Direction
<2–4 sentences: the visual and interaction idea, why it fits this audience, and the one or two signature details that make it this product's own>

## Platforms
<web / PWA / iOS / macOS; what is shared and what follows each platform>

## Tokens
<inline here or a path, e.g. `src/styles/tokens.css`>

| Group | Token | Light | Dark | Use |
|---|---|---|---|---|
| Color | --bg | | | page background |
| Color | --surface | | | raised areas, sparingly |
| Color | --text | | | body text (≥ 4.5:1 on --bg) |
| Color | --text-muted | | | secondary text (≥ 4.5:1) |
| Color | --line | | | dividers, input borders (≥ 3:1 for inputs) |
| Color | --accent | | | primary action, key brand moment only |
| Color | --success / --warning / --danger | | | states, always with icon or text |
| Type | --font-display / --font-body | | | |
| Type | --text-xs … --text-3xl | | | ≤ 6–7 sizes |
| Space | --space-1 … --space-8 | 4 8 12 16 24 32 48 64 | | |
| Shape | --radius-sm / --radius-lg | | | |
| Elevation | --shadow-1 / --shadow-2 | | | floating things only |
| Motion | --dur-fast / --dur-base, --ease-out | 150ms / 220ms | | |

## Components
<the project's buttons, inputs, lists, cards, nav; one style per role, with a link to where they live in code>

## Decisions
| Date | Decision | Why |
|---|---|---|
| | | |

## Review log
| Date | What was reviewed | Verdict | Report |
|---|---|---|---|
