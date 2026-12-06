# Design quality checklist

Used in every Review. Go through the rendered screenshots at each width (phone 390, tablet 820, desktop 1440) and color scheme, plus `*-audit.json` from `render.mjs`. Read the `-tileN` slices for detail; the `-full` image is only for overall rhythm. Mark each line **Pass / Finding / Not checked (why)**. Anything that couldn't be seen rendered is "Not checked", never "Pass".

The audit JSON measures what eyes are bad at (contrast ratios, tap target sizes, font-size count, overflow). The screenshots answer what numbers can't (hierarchy, balance, taste). Use both.

## 1. First impression (5-second test, fold screenshot)
- [ ] It's obvious what this is and who it's for.
- [ ] One clear primary action, visually dominant and in the user's words.
- [ ] One focal point. The eye knows where to land first, then second.
- [ ] It looks made for this audience and doesn't trip the "generic AI app" list in `principles.md`.
- [ ] The brand voice comes through (type, color, words) without decoration doing the work.
- [ ] Inner pages share the home page's system (container width, section pattern, buttons, footer, closing call to action). A polished home page over plain inner pages is common drift on small sites. Compare each inner page's closing panel and hero with home's at desktop width.

## 2. Hierarchy and layout
- [ ] Heading levels are clearly different sizes. There aren't 3+ sizes within a few pixels of each other.
- [ ] Content aligns to a grid, and left edges line up (squint at the full screenshot).
- [ ] Related items are grouped by proximity, and the gaps between groups are bigger than gaps within them.
- [ ] Reading line length is 45–80 characters on desktop.
- [ ] Nothing important is below the fold on phone that needs to be above it (primary action, key status).
- [ ] Dense data (tables, lists) is scannable: aligned numbers, quiet separators, sticky headers where long.

## 3. Typography
- [ ] At most 2 families. Audit `fontFamilies` matches the intended families, with no fallback fonts showing.
- [ ] Type scale has about 6 sizes or fewer in active use (audit `fontSizes`), each mapped to a token. Odd one-offs (e.g. 13px, 15px and 17px together) are findings.
- [ ] Body text ≥ 16px on phone, and nothing under 12px except legal or tabular fine print.
- [ ] Line height 1.4–1.6 for body and 1.1–1.25 for large headings. Headings are tracked a little tighter and small caps labels a little wider.
- [ ] Numbers in tables and stats use tabular figures.
- [ ] No widows or orphans on key headings (use `text-wrap: balance`, or adjust).

## 4. Color
- [ ] Palette = neutrals + one accent + semantic colors (success, warning, danger, info), all as tokens. Audit `textColors` shows no stray values.
- [ ] The accent means "act here" or "brand moment", and isn't sprinkled everywhere.
- [ ] Contrast: body text ≥ 4.5:1, large text and UI parts (borders of inputs, icons that carry meaning) ≥ 3:1. Audit `lowContrast` is empty, or each item is explained.
- [ ] State never relies on color alone (add an icon, text or shape).
- [ ] Dark mode: if offered, designed rather than inverted, with lifted surfaces, softer accent and no pure black under pure white text. If not offered, the page sets `color-scheme: light` and that is a decision written in `DESIGN.md` (audit `supportsDarkScheme`).

## 5. Spacing and shape
- [ ] All gaps come from one scale (e.g. 4, 8, 12, 16, 24, 32, 48, 64).
- [ ] Padding matches inside the same kind of component.
- [ ] At most 2 corner radii, used for a reason. Containers aren't nested more than needed (no card soup).
- [ ] Shadows only on elements that float, from one elevation scale.
- [ ] Generous outer margins: 16px minimum page gutter on phone, and a max content width on desktop.

## 6. Components and states
- [ ] Each role (primary, secondary and tertiary button, input, link, card, tab) has exactly one style.
- [ ] Every interactive element has hover, focus-visible, active and disabled styles.
- [ ] Loading: skeletons or inline progress where waits are > 300ms, and no layout jump when content arrives.
- [ ] Empty states explain what will appear and offer the first action.
- [ ] Errors say what happened and how to fix it, placed next to the cause, in plain words. No raw codes.
- [ ] Success is confirmed quietly (inline or toast) and doesn't block.
- [ ] Long text, long names, missing images and 0, 1 and many items have all been looked at.
- [ ] Forms: labels visible (not placeholder-only), sensible input types and autocomplete, errors on blur or submit, and the primary button says what it does.

## 7. Interaction and motion
- [ ] Every action gets feedback within 100ms (press state, spinner or optimistic update).
- [ ] Motion explains change (where something came from or went), 150–250ms, no bounce on serious tasks.
- [ ] `prefers-reduced-motion` respected (audit `respectsReducedMotion`).
- [ ] Destructive actions confirm or offer undo (undo preferred).
- [ ] Keyboard: logical tab order, visible focus, Escape closes overlays, and common shortcuts on desktop power tools.

## 8. Responsive
- [ ] No horizontal scroll at any width (audit `horizontalOverflow` is null).
- [ ] Layout changes at each breakpoint are designed, not just stacked. Phone gets the main task first.
- [ ] Tap targets: ≥ 44×44pt on touch (Apple) and ≥ 24×24 CSS px at minimum (WCAG 2.5.8). Audit `smallTapTargets` gives each miss a severity: `wcag-fail` (fix), `under-24-but-spaced` (passes WCAG by spacing; fix if it's a main action), `touch-advisory-under-44` (Polish). Inline links in running text are already excluded.
- [ ] Navigation fits each size: on phone, a short top bar or a bottom bar for app-like products; long horizontal nav wrapping onto two lines is a finding.
- [ ] Images are sized and cropped for each width, with no tiny unreadable screenshots on phone.

## 9. Accessibility (WCAG 2.2 AA minimum)
- [ ] One `h1`. Headings in order describe the page (audit `headings`).
- [ ] Landmarks (`header`, `nav`, `main`, `footer`). The `lang` attribute is set.
- [ ] Images: meaningful alt text, or `alt=""` when decorative (audit `imagesWithoutAlt`).
- [ ] Every control has a label (audit `unlabeledControls` = 0). Icon-only buttons have `aria-label`.
- [ ] Focus is never trapped or lost, and dialogs return focus to the element that opened them.
- [ ] Zoom to 200% works with no loss of content. Text isn't baked into images.
- [ ] Video has captions. Nothing autoplays with sound.

## 10. Content and microcopy
- [ ] Headings say something specific to this product and audience.
- [ ] Buttons are verbs + objects ("Save changes", "Book a session").
- [ ] Same word for the same thing everywhere (don't say "client" on one screen and "customer" on another).
- [ ] No jargon the audience wouldn't use. Numbers are formatted and have units.

## 11. Polish (what separates good from professional)
- [ ] Favicon, app icon, page titles, social preview image (`og:image`) and theme-color are set on every page and look right (audit `meta`).
- [ ] Icons come from one family, at one stroke weight, and are optically sized with text.
- [ ] Images have consistent treatment (ratio, radius, color grade).
- [ ] No console errors on load (audit `consoleErrors`; analytics blocked on this machine are split into `blockedAnalytics` and aren't site bugs). No layout shift on load.
- [ ] Performance feels instant: fonts preloaded, images sized, nothing heavy above the fold.
- [ ] Print, share and PDF outputs (if any) look designed too.

## 12. Journey (across screens, not one screen)
- [ ] The main task takes the fewest steps that still feel safe.
- [ ] The primary conversion (contact, sign-up, booking) is one tap from every page and always reaches the same working form. Check audit `actions` on each page: every call to action for it points to the same place, with one label.
- [ ] Link glyphs are consistent: ↗ only for links that leave the site, → for in-site navigation.
- [ ] Users can always tell where they are, how they got there and how to go back.
- [ ] Nothing is redundant: no two screens or controls do the same job.
- [ ] Features with little use are moved out of the main path rather than left to compete with it.
