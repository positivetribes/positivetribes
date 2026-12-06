# Platform conventions

Design for the platform the user is on. Share the brand (color, type voice, words and iconography) across platforms, but let structure, navigation, controls and gestures follow each platform. A web app forced to look like iOS feels fake, and an iOS app built like a web page feels cheap.

Official sources (read the relevant page when a question goes beyond this summary):
- Apple Human Interface Guidelines: https://developer.apple.com/design/human-interface-guidelines
- WCAG 2.2 quick reference: https://www.w3.org/WAI/WCAG22/quickref/
- WAI-ARIA Authoring Practices (patterns for menus, tabs, dialogs): https://www.w3.org/WAI/ARIA/apg/patterns/
- web.dev (Core Web Vitals, responsive images, PWA): https://web.dev/learn
- MDN on installable PWAs: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps

## iOS and iPadOS

- **Navigation:** a tab bar for 2–5 top-level sections, with navigation stacks inside each one (large title, then inline title on scroll). Use sheets for focused sub-tasks and full-screen modals only for tasks that take over the app. iPad uses a sidebar (split view) when there are more sections or the content is wide.
- **Type:** San Francisco through the system text styles (Large Title 34, Title 1 28, Title 2 22, Title 3 20, Headline 17 semibold, Body 17, Callout 16, Subheadline 15, Footnote 13, Caption 12/11). **Support Dynamic Type**: layouts must hold at the largest accessibility sizes. A custom brand font is fine for titles if it scales with Dynamic Type.
- **Color:** use semantic system colors (label, secondaryLabel, systemBackground, separator) so Light, Dark and Increased Contrast modes just work. One tint color for interactive elements.
- **Controls:** native controls (toggles, pickers, segmented controls, swipe actions, context menus, pull to refresh). Don't rebuild them with custom drawings.
- **Touch:** targets ≥ 44×44pt. Respect safe areas (notch, Dynamic Island, home indicator). Swipe back must always work.
- **Feedback:** haptics for meaningful moments (success, warning, selection change) and never for decoration.
- **Spacing:** standard 16pt margins (20 on larger phones). Use inset grouped lists for settings-style content.
- **Icons:** SF Symbols, matched to text weight and scale.
- **SwiftUI note:** default components plus system styles get most of the way to native. Review the screens in the simulator with `xcrun simctl io booted screenshot <file>`, in both appearances (`xcrun simctl ui booted appearance dark`) and at a large Dynamic Type size (`xcrun simctl ui booted content_size accessibility-extra-large`).

## macOS

- **Structure:** a window with a toolbar, a sidebar for sources and navigation, and content plus an optional inspector. Menu bar commands for everything, with standard shortcuts (⌘N, ⌘F, ⌘, for Settings, ⌘Z).
- **Density:** denser than iOS (body 13pt, controls about 22–28pt tall). Pointer precision allows smaller targets but not cramped ones.
- **Behavior:** hover states, right-click context menus, drag and drop, multi-select, resizable windows that keep a sensible minimum size, and remembered window size and state.
- **Appearance:** follows the system accent color and light/dark modes, using vibrancy materials only where macOS uses them (sidebars, popovers).
- **Settings** go in a Settings window, not a page inside the main window.

## Web applications

- **Structure:** semantic HTML first (`header`, `nav`, `main`, `button` for actions, `a` for navigation). It keeps accessibility and keyboard support nearly free.
- **Navigation:** URLs for every meaningful state (shareable, back button works). A top bar or sidebar for apps; keep site nav short and avoid wrapping.
- **Type:** a deliberate pairing or a deliberate system stack (`system-ui`). Self-host and preload fonts, use `font-display: swap`, and control line length with `max-width` in `ch`.
- **Layout:** a fluid content width with a max (about 1200–1280px for apps, about 680–720px for reading). CSS grid and flex with `gap`, using the spacing tokens.
- **Interaction:** hover for pointer devices only (`@media (hover:hover)`), `:focus-visible` styles, keyboard shortcuts for frequent actions in tools.
- **Performance is part of design:** LCP < 2.5s, CLS < 0.1, INP < 200ms. Give images sizes, lazy-load below the fold, and keep the first screen light.
- **Themes:** tokens as CSS custom properties on `:root`, dark values under `@media (prefers-color-scheme: dark)`, and `color-scheme` set so form controls and scrollbars match.

## Responsive (phone ↔ desktop)

- **Design the phone layout first for consumer and community audiences, and desktop first for admin and data tools.** Design both on purpose either way.
- Use breakpoints where the content breaks, not at device sizes. Typical checks are 390, 820 and 1440 (what `render.mjs` captures).
- On phone, put the main task first, move secondary navigation into a menu or bottom bar, make tables into cards or rows with the key columns, and give forms one column with large targets.
- Use fluid type for display sizes (`clamp()`), and keep body text fixed for readability.
- Touch and pointer: no essential action hidden behind hover.

## Progressive Web Apps

- Manifest: `name`, `short_name`, `start_url`, `display: standalone`, `theme_color` and `background_color` matching the app, maskable icons at 192 and 512, and an Apple touch icon (180).
- In standalone mode there's no browser chrome, so the app needs its own back navigation, title and pull-to-refresh or refresh control. Use `env(safe-area-inset-*)` with `viewport-fit=cover`.
- Make it feel native: no visible tap highlight flashes, a sensible `overscroll-behavior`, no accidental text selection on controls, and fast cold start with a splash that matches the background color.
- Offline and flaky network: show what's cached, queue actions, say clearly when offline, and never fail silently.
- Install prompt: offer only after the user has had value, never on the first visit.
- iOS specifics: test "Add to Home Screen" in Safari, status bar style (`apple-mobile-web-app-status-bar-style`), and that push and badging are set up only if the product needs them.

## Email and documents (when the product sends them)

- Emails: single column ≤ 600px, live text rather than images of text, a dark-mode-safe logo, one clear button, and a plain-text version.
- PDFs and print: `@media print` styles, page breaks between sections, no navigation and no dark backgrounds.
