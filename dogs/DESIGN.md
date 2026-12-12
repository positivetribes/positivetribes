# Design: Rosie & Roxy (family dogs app)

## Audience and context
- Who: one family (2–3 adults), comfortable with phones.
- Where: phone first, often one-handed at a vet or ER desk, sometimes in bright light; desktop at home for paperwork.
- Main jobs: 1) know what each dog has had and what's due, 2) log a visit, bill and claim on the spot, 3) never miss a claim deadline or renewal; call the insurer in one tap.
- Feel: calm, clinical-chart clear, a little warm. Not cute, not a dashboard.

## Direction
A clinic chart: Needs attention first, then a summary card per dog, then ledgers (Insurance claims, Coming up, History). Signature details: each dog's own colour (name, chip) and mono figures for dates, weights and policy numbers. Urgent things come first; everything else is quiet.

## Platforms
Single-file web app (`public/index.html`), phone first, works at 820/1440 with a 920px max width. Native `<dialog>` for forms.

## Tokens (CSS custom properties in index.html :root)
| Token | Light | Dark | Use |
|---|---|---|---|
| --bg | #eef2f5 | #10171d | page, input fill |
| --surface | #ffffff | #18222b | cards, lists, dialogs |
| --ink | #18232d | #e4ebf0 | text |
| --muted | #5b6b78 | #93a3b0 | secondary text |
| --line | #d6dee5 | #2a3743 | dividers and card borders only |
| --field-line | #7d8d9a | #5f7182 | input, select, textarea and dog-picker borders (≥3:1) |
| --accent / --accent-ink | #2f5d8a / #fff | #7fb0e0 / #0d1620 | actions and links only |
| --rosie / --rosie-soft | #ad3a5f / #fbe7ee | #f08aa8 / #3a1d27 | Rosie's name and chip |
| --roxy / --roxy-soft | #1a7466 / #dff3ef | #5cc9b8 / #13332e | Roxy's name and chip |
| --over / -soft | #b4321f / #fde6e1 | #ff8a73 / #3d1c16 | overdue, deadline passed, destructive |
| --soon / -soft | #8a5c00 / #fff2cc | #f0c35a / #3a2f12 | due soon, claim ≤30 days, renewal ≤30 days |
| --ok / -soft | #2c7a3f / #e1f3e5 | #79cf8d / #173222 | done (rarely shown) |

Type: --display Bricolage Grotesque 800 (h1 clamp(28px,6vw,40px), dog names 24, dialog titles 22); --body Figtree (16 body and inputs, 13 meta and labels, 12 pills, chips and small text); --mono JetBrains Mono 500 for dates, weights, policy numbers and counts. No 11px and no 15px (iOS zooms on inputs under 16px).
Space: 4 8 12 16 20 24 28. Radius: 8 (buttons, inputs, pills, fieldset), 14–16 (cards, lists, dialogs), 99 (chips, tabs, filter pills).
Elevation: none except the dialog backdrop. Motion: row hover 150ms; reduced motion respected.

## Components
- Primary button: filled --accent, 600, min-height 44. One per view (Add record; Save in dialogs).
- Secondary button: --surface fill, --line border, min-height 44. Destructive: --over text and border, always confirms inline.
- Text link button (`.link`): --accent 600 13px, 44px hit area via padding.
- Needs attention: above the dog cards, covers both dogs whatever the filter. Holds overdue or due-in-60-days records and claims to file with ≤30 days left or past their deadline. When empty, one line: "All caught up: nothing due in the next 60 days."
- Dog card: name, weight and date, Next due (pill hugs its text), Last given (name left in ink, date right in mono muted, max 6), Insurance block.
- List row: date column 104px (100 on phone), nowrap mono date plus small relative line; dog chip and item; meta line; notes muted with "Note: ". Pill only for state (Booked / Not booked / Overdue / claim states). History rows have no pill and show the latest 10, then "Show all N".
- Pills: state only. Red = past a deadline, amber = act within 30 days, neutral = waiting. A deadline-passed pill always says what to do next. Pills may wrap on the phone.
- Dialog form: one column on phone except number pairs (`.grid2.keep`); sticky actions bar at the bottom; errors directly above the actions; fields show only when they apply (follow-up only for Done, reimbursed only for Paid). Selects and action buttons min-height 44.
- Paperwork: thumbnail grid in dialogs, 📎 chips (44px) on the card.

## Decisions
| Date | Decision | Why |
|---|---|---|
| 2026-12-12 | Needs attention includes urgent claims and sits above the dog cards | urgent money items were 3 screens down on the phone |
| 2026-12-12 | Inputs and body 16px | iOS zooms on focus under 16px |
| 2026-12-12 | Pills carry state only, not repeated dates; none in History | pill inflation hid the red and amber claims |
| 2026-12-12 | Light dog and amber tokens darkened, --field-line added | WCAG AA text and input boundaries |
| 2026-12-11 | Renewal shows as a pill only inside 30 days | keep amber rare |

## Open (Eric)
- Optional: a record type (vaccine / med / visit) so "Last given" shows only vaccines and meds, or rename it "Most recent".
- Polish backlog: in list rows, show a "2 of 2:" dose prefix in the meta line ("Dose 2 of 2") so the item name stays on one line.

## Review log
| Date | What | Verdict | Report |
|---|---|---|---|
| 2026-12-11 | Insurance additions | Fix first → Ship | kits/design-director/reviews/2026-12-11-dogs-review.md |
| 2026-12-12 | Whole app | Fix first | kits/design-director/reviews/2026-12-12-dogs-review.md |
| 2026-12-12 | Whole app, re-review | Ship | kits/design-director/reviews/2026-12-12-dogs-review.md (round 2) |
