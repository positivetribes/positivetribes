# Design: Positive Tribes website (positivetribes.org)

The design source of truth for the main site pages. The Design Director (`kits/design-director/`) reviews against it. Tokens and shared components live in `site.css`; change a decision here first, with the date and reason.

## Audience and context
- Who: executive directors and program leads at small to mid-size US nonprofits. Often not technical, often older, deciding whether to trust a very small partner.
- Where: desktop at work first; phone from an email or LinkedIn link second.
- Main jobs: 1) understand what Positive Tribes does and whether it's for them, 2) see proof (projects, people, prices), 3) start a conversation.
- Feel: warm, trustworthy, plain-spoken. Not startup-slick, "AI" hype or agency gloss.

## Direction
An editorial look: warm paper, serif display type and one rust accent, like a well-made annual report rather than a SaaS landing page. Signature details: the italic rust word in the H1 and the "Old way / Positive Tribes way" comparison. Proof (real prototype screens, outcomes) persuades, not decoration.

## Platforms
Static web pages, each with its own `<style>`, plus the shared `site.css` / `site.js` loaded last. Light only.

## Tokens (in `site.css`)

| Group | Token | Value | Use |
|---|---|---|---|
| Color | --bg (alias --paper) | #f7f6ef | page background |
| Color | --surface (alias --white) | #fffdf8 | cards, inputs |
| Color | --pale | #e9eddf | notes, callouts |
| Color | --ink | #243f36 | text, primary button, closing panel |
| Color | --muted | #59665e | secondary text (≈5.6:1 on --bg) |
| Color | --line | #d9dfd4 | dividers |
| Color | --line-strong | #7d8a80 | input borders (≥3:1) |
| Color | --rust | #a94c32 | eyebrows, H1 accent word, focus ring (≈5.2:1) |
| Color | --danger | #9a3322 | form errors, always with text |
| Type | Fraunces / DM Sans | self-hosted | display / body |
| Type | --text-xs…2xl | 12 / 14 / 16 / 20 / 26 / 36px | nothing under 12px; body 16 |
| Type | display | H1 clamp(44px,7vw,76px), section H2 clamps, prices 42px | the only sizes outside the scale |
| Space | — | 4 8 12 16 24 32 48 64 96 | |
| Layout | container / measure | 1180px / 68ch | |
| Shape | radius | 4px buttons, inputs, screenshots / 8px cards, panels | |

## Components
- **Primary button** (`.button`): filled --ink, 48px tall, one per view. **Secondary** (`.button.secondary`): outlined. On the dark closing panel: pale fill.
- **Text link CTA:** 44px min height; → for in-site links, ↗ only for external, no glyph on buttons that open the form.
- **Header:** logo · Our projects · Care plans · About us · Donate (when donations are on) · Contact button. Below 900px: logo · Contact · Menu (sheet with 48px rows).
- **Footer:** one line: org, EIN, email, Volunteer, Donate, Get help, Privacy, Client hub, 2026 in review.
- **Inner-page section:** h2 in the left column (1fr), content right (2fr) at ≥900px; stacked below. A section must start with its `h2` to get the label column; kickers go only above the H1 or inside closing panels.
- **Shared header CSS** lives once in `site.css`, scoped to `body.inner` and `body.year` (/2026/); home keeps its own header styles. Never copy it into a page.
- **Form fields** (contact, volunteer, get help, donate): visible 14px/600 labels, 1px `--line-strong` borders (3:1 or better), 4px radius, full-width `.button`; Volunteer uses `.contact-page-form`.
- **Give panel** (Donate, and the compact version on /2026/): `--surface`, 1px `--line`, 8px radius, max 560px. One time/Monthly segmented control (48px, `--ink` border, selected filled). Amount buttons $25/$100/$500/$1,000+, 4-up, 2×2 below 480px, 48px, `--line-strong`, selected 2px `--ink`. One "what it does" line, the gift amount field, a full-width `.button` "Give $N".
- **Closing panel** (`.closing`): Home, Projects, Care and About end with one, and one filled "Start a conversation" button. Contact, Get help, Volunteer and Donate don't: their own form is the page's action. Privacy doesn't either.
- **Project card:** a 16:10 prototype screenshot (never showing a partner's name the site keeps anonymous), label, title, text. No icons.
- **Contact:** the form on `/contact.html` (and the home dialog; keep both option lists and the server allowlist in `contact-worker.mjs` the same). Every contact link goes to `/contact.html?reason=…`; one label, "Start a conversation".

## Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-06 | Light only | Paper-and-ink brand; one theme done well |
| 2026-12-06 | Contact form on /contact.html; every contact CTA goes there | One tracked conversion path from every page |
| 2026-12-06 | At most 6 text sizes plus display sizes, nothing under 12px | Legibility for older readers; clear hierarchy |
| 2026-12-06 | ↗ means external only | Matches what readers expect |
| 2026-12-06 | Proof over decoration: prototype screenshots, no card icons | Trust is the site's main job (Eric approved screenshots) |
| 2026-12-06 | Nav: Our projects, Care plans, About us, Donate, Contact; Volunteer and Get help in the footer | Header fits one row; Donate stays visible for giving and Ad Grants (Eric) |
| 2026-12-06 | One primary button style (`.button`, filled `--ink`); never a filled rust button | Rust marks emphasis words; one style per role |
| 2026-12-06 | Shared header CSS only in `site.css` | Per-page copies drifted (the 2026 page never got one) |

## Review log

| Date | What was reviewed | Verdict | Report |
|---|---|---|---|
| 2026-12-06 | home, projects, care, contact | Fix first | `kits/design-director/reviews/2026-12-06-positivetribes.org-review.md` |
| 2026-12-06 | re-review after fixes | Fix first (closing panel bug), fixed the same day | `kits/design-director/reviews/2026-12-06-positivetribes.org-v2/` |
| 2026-12-06 | about, donate, 2026, volunteer, get help, privacy (+ regression check of the first four) | Fix first; Ship after fixes the same day | `kits/design-director/reviews/2026-12-06-positivetribes.org-pages-review.md` |
