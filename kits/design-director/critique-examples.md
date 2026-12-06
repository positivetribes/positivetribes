# Critique examples

A good finding names **where** it is, **what** is seen, **why** it hurts the user (tied to a principle), and the **exact fix** (tokens and values a developer can apply without asking). A weak finding states an opinion.

## Weak vs strong

| Weak | Strong |
|---|---|
| "The header feels cluttered." | **Header, phone 390** — 7 nav links wrap onto two lines above the hero, so the first screen spends 150px on navigation before the headline. *Why:* the main message drops below the fold for most phone visitors (P1 simplicity, checklist 8). *Fix:* below 640px show logo + "Contact" button + a menu button (44×44) that opens a sheet with the full nav; the hero then starts at about 72px. |
| "Make the button pop more." | **Primary CTA, all widths** — the "Book a call" button uses `--ink` on `--paper` at the same weight as the 3 secondary links next to it. *Why:* there's no single obvious next step (checklist 1). *Fix:* primary = filled `--accent`, white label, 48px tall, 20px horizontal padding; make the others text links in `--muted`. Keep one filled button per view. |
| "Colors are off." | **Body text, all widths** — `#8a8f98` on `#ffffff` = 3.3:1 (audit `lowContrast`, 14 items). *Why:* fails WCAG AA 4.5:1, so it's hard to read for older users and in sunlight. *Fix:* `--text-muted: #5f6670` (5.9:1). Keep the lighter gray only for disabled text. |
| "Too many font sizes." | **Type scale** — audit shows 11 sizes in use (11, 12, 13, 14, 15, 16, 17, 22, 25, 26, 37px). 25 and 26 are both used for H3. *Why:* sizes this close read as mistakes, and the hierarchy blurs (P4). *Fix:* scale 12/14/16/20/28/40/64 as tokens `--text-xs…--text-3xl`; map 11→12, 13→14, 15→16, 17→16, 22→20, 25/26→28, 37→40. |
| "Looks a bit generic." | **Feature section, desktop** — three identical rounded cards with an icon, bold title and two lines each: the stock SaaS template. *Why:* it reads as template-made and adds containers where white space would do (Avoid: card soup). *Fix:* a three-column text grid with no card backgrounds, a number or small illustration in the brand accent, titles at `--text-lg`, 48px column gap; let the alignment do the grouping. |
| "Empty state needs work." | **Clients list, 0 clients** — shows an empty table with headers only. *Why:* a new user doesn't know what goes here or what to do (checklist 6). *Fix:* center-left block: title "No clients yet", one line "Clients you add appear here with their open projects.", primary button "Add client". Hide the table headers until there's at least one row. |

## Example review (excerpt)

```
# Design review: Volunteer sign-up (2026-12-06)
Verdict: Fix first — the form works, but on phone the main action is below the fold and two fields fail contrast.

What works
- Warm, specific headline ("Give two hours, help a family eat well this week") — the audience sees itself.
- One-column form with visible labels and correct input types; autocomplete works.
- Restrained palette: the accent appears only on the submit button.

Fix first (ranked by impact)
1. Phone 390, fold: the 220px hero image pushes the form below the fold. → Below 640px, crop the image to 120px tall (object-position: center 30%) or move it after the form.
2. Placeholder-gray helper text 3.1:1 (audit). → --text-muted #5a625c (5.4:1).
3. Submit says "Submit". → "Sign me up"; while sending, show "Signing you up…" with the button disabled; success replaces the form inline.

Polish
- Date chips are 32px tall on touch. → 44px min.
- 13px and 15px both used for helper text. → 14px (--text-sm).

Not checked
- Error states: couldn't trigger without posting to production. Needs a dev URL.
```

## Challenging the brief (be opinionated, kindly)

> You asked for a dashboard with 8 KPI tiles on the home screen. Coordinators open this app to see who's scheduled today and fill gaps. I'd lead with **today's schedule and open slots**, and put a single line of 3 numbers above it (open slots, confirmed, new sign-ups). The other 5 metrics go on a Reports page. That shortens the main task from 3 taps to 1. If the funder report is the real reason for the tiles, a monthly PDF does that job better. Want me to spec it that way?

Rules when pushing back: name the user need, offer a concrete alternative, say what it costs or saves, and leave the decision to the person.

## Words to avoid in findings

"pop", "clean", "modern", "sleek", "feels off", "better UX", "more professional". Each is an opinion with no fix. Replace it with what you see, why it matters and the value to change.
