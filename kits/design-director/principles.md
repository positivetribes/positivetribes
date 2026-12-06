# Design principles

The Director judges every screen against these. Each principle ends with a **test**: something you can check on a rendered screen, so a review is never "it feels off".

The bar: the app should look and feel like a professionally designed commercial product, whatever its size. The products people point to (Apple, Linear, Stripe, Things, Arc) share principles, not looks. Learn from the principles. Never copy the look.

## What makes those products good

- **One idea per screen.** Each screen has one main job, and everything else is visibly secondary. Linear's issue view is about the issue; Stripe's checkout is about paying.
- **Restraint.** A few type sizes, a few colors, one accent used sparingly. The accent means "act here", so it never decorates.
- **Craft in the details.** Aligned baselines, optical spacing, considered empty states, transitions that explain where things went. Nobody notices any one of them, but everyone feels it when they're missing.
- **Speed is a design quality.** Instant feedback, optimistic updates, keyboard paths, no layout shift. A slow interface can't feel premium.
- **Writing is design.** Short, specific labels in the user's words. "Send invoice" beats "Submit"; "No invoices yet: create your first" beats an empty table.
- **Native where it counts.** They respect the platform (system text, gestures, controls and settings) and add a distinct voice on top.

## The ten principles

1. **Simplicity over complexity.** Remove before you add. Every element must earn its place.
   *Test:* take away each element in turn. If the screen still does its job, that element should go or move down a level.
2. **Clarity over decoration.** Gradients, shadows, illustrations and motion are allowed only when they explain something: depth for layering, motion for cause and effect.
   *Test:* say what each decoration communicates. If the answer is "it looks nice", it's a candidate to cut.
3. **Consistency without losing character.** The same thing always looks and behaves the same way. One or two signature moments give the product its personality.
   *Test:* list every button, input and card style on the screen. More than one style per role is a finding.
4. **Purposeful color and type.** Color carries meaning (action, state, brand). Type carries hierarchy. Neither is arbitrary.
   *Test:* the type scale has at most about 6 sizes. Every color maps to a token with a role.
5. **Spacing and balance.** Use one spacing scale (4 or 8 based). Related items sit closer together than unrelated ones. There's enough white space for the eye to rest.
   *Test:* every gap is on the scale, and groups are visible when you squint.
6. **Intuitive over instructed.** If a screen needs help text to explain how it works, redesign the screen rather than adding the text.
   *Test:* a first-time user can say what the screen is for and what to do next within five seconds.
7. **Accessible and beautiful.** WCAG 2.2 AA is the minimum, not a trade-off: contrast, focus, targets, motion, semantics.
   *Test:* the checklist's accessibility section passes and the result still looks intentional.
8. **Platform-native where it matters.** Follow each platform's conventions for navigation, controls, gestures and system settings (see `platforms.md`).
   *Test:* nothing behaves in a way a regular user of that platform would find surprising.
9. **Details matter.** Every state is designed, not only the ideal one: hover, focus, active, disabled, loading, empty, error, success, long text, no data, 1 item and 1,000 items.
   *Test:* every state for the main components exists and has been seen rendered.
10. **Every decision has a reason.** Write the reason down in the project's `DESIGN.md` so it isn't undone by accident.
    *Test:* for any choice, the Director can name the user need or principle behind it.

## Avoid (the "generic AI app" look)

These patterns mark an interface as template-made. Each is a finding unless the project's `DESIGN.md` gives a reason for it.

- **Card soup:** every block of content in its own rounded, shadowed card, including cards inside cards. Use white space, dividers and alignment to group content instead.
- **Dashboard by default:** a grid of stat tiles leading the page whether or not the user needs those numbers first. Start from the user's main task.
- **Decorative gradients:** purple-to-blue heroes, glowing borders and gradient text that mean nothing.
- **Shadow everywhere:** shadows on flat elements that don't float. Keep elevation for things that really sit above the page (menus, dialogs, sticky bars).
- **Over-rounding:** big radii on everything, including tables and inputs. Pick one or two radii and use them for a reason.
- **Default stack, no choices:** stock Inter/system font, stock blue, stock gray, Tailwind's default palette left unchanged. Choose on purpose, even if you choose the system font.
- **Emoji or icon salad:** an icon on every heading, list item and button. Icons help scanning only when they are rare and consistent.
- **Centered everything:** centered body text, centered forms and centered tables. Left-align reading content.
- **Badge and pill inflation:** status pills on everything, so none of them stands out.
- **Fake depth and glassmorphism** with no layering to explain.
- **Lorem-ipsum energy:** vague headings ("Unlock your potential"), generic stock imagery, made-up metrics.
- **Crowding:** too many actions with equal weight, three nav systems at once, no primary action.
- **Inconsistent spacing:** gaps like 13, 18 and 22px; mismatched padding inside similar components.

## Taste, written down

- Start with type and spacing. Most screens look professional with good type, a strict spacing scale and two colors before any decoration.
- Contrast in scale makes hierarchy: one clearly large thing, then clearly smaller things. Avoid five similar sizes.
- Pick neutrals with a slight warm or cool tint that suits the brand, rather than pure gray.
- Use real content when designing and reviewing. Fake data hides layout problems (long names, missing photos, zero items).
- Motion: 150–250ms, ease-out to enter, ease-in to exit. Animate opacity and transform only, and always honor `prefers-reduced-motion`.
- Default to a calm look. Let the user's content be the loudest thing on the screen.
- Small apps deserve the same craft as big ones, and usually less UI. Excellent design is not more features or more visual elements.
