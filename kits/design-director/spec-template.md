# Design spec template

A spec is what a developer (person or agent) builds from without guessing. Every value is a token or a number; every state is listed; every acceptance check can be seen on a screenshot. Keep it as short as the feature allows: a one-screen change gets a half-page spec.

```markdown
# Spec: <screen or feature> (<YYYY-MM-DD>)
Requirement: <requirements file row or issue this serves>
User and job: <who, what they're trying to do, how often, on which device>
Success: <what's true for the user when this works, e.g. "books a slot in under 30s on phone">

## Layout
- Phone (≤ 639): <order of blocks, top to bottom; what's hidden or collapsed>
- Tablet (640–1023): <changes>
- Desktop (≥ 1024): <grid, max width, columns>
<optional ASCII wireframe>

## Tokens used
<only the ones this screen uses; new tokens are added to DESIGN.md first>
| Role | Token | Value |
| Page background | --bg | #f7f6ef |
| Primary action | --accent | #a8492c |

## Components
| Component | Variant | Content | Notes |
| Button | primary | "Book this slot" | one per view, 48px tall |

## States
| State | What shows | Copy |
| Loading | skeleton rows ×3, no spinner | — |
| Empty | message + action | "No open slots this week. Get notified when one opens." |
| Error | inline under the field / banner for network | "Couldn't save. Check your connection and try again." |
| Success | inline confirmation, list updates | "Booked. We'll email you a reminder." |
| Long content / many items | <truncation, wrapping, pagination> | |

## Interaction
- <keyboard, focus order, shortcuts, gestures>
- Motion: <what animates, duration, easing; reduced-motion fallback>

## Accessibility
- <headings, labels, aria for custom widgets, focus management, contrast notes>

## Acceptance (the Director checks these on screenshots)
- [ ] Matches layout at 390 / 820 / 1440
- [ ] All states above rendered and reviewed
- [ ] Audit clean: no overflow, no contrast misses, no small targets
- [ ] <feature-specific checks>

## Out of scope
- <what this spec deliberately doesn't change>
```
