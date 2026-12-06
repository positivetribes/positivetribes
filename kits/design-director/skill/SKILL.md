---
name: design
description: Run the Design Director on any project: set a design direction and DESIGN.md before building UI, write a developer-ready spec, or review real rendered screens (phone/tablet/desktop, light/dark) and apply the fixes. Use when Eric says /design, "review the design", "design this", "make it look professional", or before merging a UI change or showing a client a PoC.
argument-hint: "direction|spec|review [url, path or screen]"
---

Run the `design-director` agent (Opus) for the mode in the arguments: `direction`, `spec` or `review` (default `review`). The kit is in `/Users/eroberts/Projects/PositiveTribes/kits/design-director/` (README explains it).

## Steps

1. **Find the target.** Use the URL or path in the arguments. Otherwise, for a web project: a running local dev server (check the usual ports or the project's CLAUDE.md for its dev command; start it in the background if needed and say so), or the public production URL if the screen is public. Never point it at a page behind Cloudflare Access by weakening Access; use the local dev URL instead. For iOS, make sure a simulator is booted with the app.
2. **Render first (review mode, and direction mode when screens exist):**
   `node /Users/eroberts/Projects/PositiveTribes/kits/design-director/render.mjs <url> --name <screen>`
   Run it once per key screen (e.g. home, a list, a form). Screens with client data stay in the git-ignored `reviews/` folder.
3. **Run the agent** with: the mode, the project folder, the screenshot folder(s), the requirements file path if any, `DESIGN.md` path if any, a previous report if this is a re-review, and anything Eric said about audience or goals.
4. **Save the report** to `kits/design-director/reviews/<YYYY-MM-DD>-<project>-<mode>.md`. If it returned DESIGN.md text, write or update the project's `DESIGN.md`.
5. **Act on it:**
   - Review: apply the **Fix first** items in the project (on a branch, following that repo's rules), re-render, and re-run the agent on just those items until the verdict is Ship or only Polish and Needs Eric remain. Polish items go into the project's backlog or hub as ideas, not into this change, unless they're trivial.
   - Direction or Spec: show Eric the direction and the **Needs Eric** decisions before building.
6. **Report to Eric** in a few lines: verdict, what was fixed, what needs him, and the report path. Add a row to the project's `DESIGN.md` review log.
7. **Keep it sharp:** if the agent missed something or flagged something harmless, add a dated line to the Lessons in `/Users/eroberts/Projects/PositiveTribes/kits/agents/agents/design-director.md`.

Before a client sees the result, the usual client rules still apply (hub item, Salesforce Task, requirements file).
