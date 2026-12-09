# Hub feature map

How a person reaches every feature of the Tribe Hub, written for an agent that has to find a screen from a vague report
("the waiting thing is wrong", a screenshot with "???"). For each feature: where it lives, how to get there, what to
click, which code draws it and which API it calls. The `smoke` block at the end is the list `scripts/verify.mjs` opens
and checks, so keep it in step with this file.

Read with `hub/CLAUDE.md` (what each feature does and why). This file is only about getting there.

## Running it locally

- `node scripts/verify.mjs --serve` starts a local hub at http://localhost:8791 on its own fake database
  (`.wrangler/verify/db`, seeded from `scripts/verify-seed.sql`). Never hub-db.
- Sign in as a test person by opening `http://localhost:8791/?as=<email>` and then the route, e.g.
  `http://localhost:8791/?as=dana@example.org#/demo/backlog`. `?as=` is kept for the tab (sessionStorage `hub-dev-email`) and sent as
  `x-dev-email`, which the server honors only with `HUB_DEV=1` on localhost (`src/access.js`).
- Test people (all fake):

  | Email | Name | Role | Sees |
  |---|---|---|---|
  | `pt@example.org` | Pat Tribe | `pt` (Positive Tribes) | command center and every client, Preview as |
  | `dana@example.org` | Dana Director | `ed` at Demo Climbing Co (`demo`) | demo only; decides estimates; owns item 951, 956 |
  | `sam@example.org` | Sam Staff | `staff` at demo | demo only; owns item 952 |
  | `robin@example.org` | Robin Lead | `ed` at Sample Food Bank (`sample`) | sample only (use to check one client can't see another) |

- Seed: demo has projects Scheduler (Phase 1 signed off, Phase 2 in testing, Phase 3 planned) and Donor Sync; items
  951-956 (questions, changes, a problem); three documents (one hidden draft); two timeline entries shown to the client;
  a visible plan board "Rollout plan". sample has one project and one question (957).

### Local-only gaps (not bugs)

No secrets are loaded locally, so these stay empty or say they could not be read: Salesforce records, Tasks and the
Map's Task lists; Patch triage and reply drafts; client emails and phone alerts; the website digest; PoC use (no
`POC_WFA` Worker); System status (`/api/c/<slug>/status`, no `tribe-status` Worker; `verify.mjs` ignores its error).
Crons never run locally. Check those on a pull request preview or in production by reading, never by test writes to hub-db.

## Page frame (every screen)

| Feature | Where | How to reach | Code |
|---|---|---|---|
| Top bar | top of every page | always there | `public/index.html` header (`#idea-btn`, `#bell`, `#who`, `#theme`) |
| Bell (notifications) | bell icon, top right | click `#bell`; panel `#bell-panel`; each item row has "#N · Kind · from → to" (`stateLine`); Clear / Clear all (pt); Email me (client people); Phone alerts footer (pt) | `bell` code in `public/index.html`, `src/notifications.js`, `src/itemstate.js`, `src/push.js` |
| Improve this hub (ideas) | lightbulb, top bar | click `#idea-btn` → `#/<slug>/ideas` or `#/command/ideas` | `ideas` in `public/index.html` |
| Light/dark | moon/sun button | click `#theme` | localStorage `hub-theme` |
| Client switch | admin bar, `#switch` (pt, or a person with 2+ clients) | pick a client, or "Positive Tribes (command center)" | `renderBar` |
| Preview as | admin bar, `#preview` (pt inside a client workspace) | pick a person; read-only; "Exit preview" in `#preview-bar` | `setPreview` |
| Error box | `#error` under the bar | shows on any failed save or load; "Your sign-in has expired" when Access lapsed | `showError`, `send()` |

## Client workspace (`#/<slug>/...`)

Tabs under the client name: What's next, Questions & changes, Waiting on you (only when something waits), Documents,
Timeline (only with a shown entry), the plan board's title (only with a visible board). Search box at the right of the
client name heading (`/` focuses it).

| Feature | Route | How to reach / key controls | Code / API |
|---|---|---|---|
| What's next (home) | `#/<slug>` or `#/<slug>/home` | first tab. Shows banner photos, "Your next step" card (‹ › arrows, "Step through what is waiting on you"), feedback ask card, project phases with progress, testing window, Waiting on you (first five), System status line, photo strip, Donated so far ("See what was given"), support line ("Report a problem", "How fast we respond") | `home`, `nextCard`, `askCard`, `supportLine`; `GET /api/c/<slug>/projects`, `/items`, `/care`, `/status`, `/feedback` |
| Questions & changes | `#/<slug>/backlog` | second tab. Row: "Project:" select + kind tabs (Questions, Suggested changes, Test problems, Help/Requests). Show select (Everything, Waiting on you, phases); Estimate filter (pt, changes). Add button opens `addForm` (priority starts "Choose one") | `backlog`, `card`, `addForm`; `GET/POST /api/c/<slug>/items` |
| One card | `#/<slug>/backlog/<id>` | deep link scrolls to and flashes `#item-<id>`; a Wishlist item opens the Wishlist fold | `route()` |
| Old item numbers | `#/<slug>/old/<legacy id>` | old backlog sites' links | `route()` |
| Answer a question (reply thread) | on a question card | thread of replies (name, date, Positive Tribes tag; own replies have **Edit**, and **Delete reply** sits in the edit form); **Answer** or **Reply** opens answer mode with the cursor in "Add a reply" (or "Your answer"), then a folded "Add a screenshot or file", who answers, "This reply asks the client something back" (pt), "This answers it: close the question", **Post reply** (**Post answer** when it is the first). More options > **Edit question**. A stale save shows "Someone saved a change while you were editing" (or "Someone changed this reply while you were editing") beside the field. Fake thread: #952 | `replyThread`, `editor(item, mode)`, `saveEditor`, `src/replies.js`; `POST /api/c/<slug>/items/<id>/replies`, `PATCH|DELETE .../replies/<replyId>`; `PATCH /api/c/<slug>/items/<id>` with `was` |
| Status of a change/problem | card status pill picker (pt only) | New / Planned / Built / Not doing | `PATCH ... {status}` |
| Retest a fixed problem | card of a problem at Fixed, ready to retest, as its reporter (or pt) | "It works, close it" (`PATCH {done}`) or "Still broken" (note form) | `POST /api/c/<slug>/items/<id>/still-broken`, `src/stillbroken.js` |
| Estimate a change | card **Estimate** button (pt); client sees **Yes, add it to the build** / **After launch** / **Not now** (director or named contact) | `src/estimates.js`; `PUT /api/admin/items/<id>/estimate`, `POST /api/c/<slug>/items/<id>/estimate/decide` |
| Pick-list estimate | pt: in the estimate form, tick **Optional** on a line, pick **Needs** (a line above) and add a one-line note; client director: tick parts on the card (ticking one ticks what it needs; unticking unticks what needs it, each with a note), running total, **Add N to the build · $X** / **After launch** (when the pick fits 2 hours) / **Not now**; staff see the prices only; approved shows "N of M parts" and greys "Not chosen". Fake: #958 sent, #960 approved | `pickForm`, `pickReadList`, `estimateBlock` in `public/index.html`; `linesFrom`, `chosenFrom`, `decideEstimate` in `src/estimates.js`; decide body `{choice, version, lines: [indexes]}` |
| Change card under a reply | pt: reply editor (Answer/Reply, or Edit on a reply) **Show a change card under this reply**; everyone sees the card's link and estimate under that reply, deciders get the pick list there. Fake: #959 | `replyChange`, `changeSelect` in `public/index.html`; `change_id` on `POST|PATCH .../replies` (`src/replies.js`) |
| Screenshots and files | add form or Edit: "Attach files", paste/drop screenshots | `pendingShots()`; `/images`, `/files` routes |
| Test problems (UAT link) | `#/<slug>/problems` | opens Test problems with the add form, on the project in testing | `route()` |
| Phase sign-off / testing | home, project phase card while stage is `uat` | sign-off button (director) | `src/index.js` releases routes |
| Waiting on you | `#/<slug>/waiting` | tab with a count; pt sees "Waiting on them" with per-person counts; project sections folded; groups Questions, To retest (fixed problems, for whoever reported them), To decide | `waitingView`, `waitsOnMe`, `retester` |
| Documents | `#/<slug>/documents` | project folders (collapsed) + General | `documents` |
| Timeline (client) | `#/<slug>/timeline` | read-only chart of shown entries | `timelineView`, `public/timeline.js`, `clientTimeline` |
| Plan board | `#/<slug>/plan` | columns of cards; drag or Column picker; Only mine / Hide done; Next for you | `planView`; `GET /api/c/<slug>/boards`, `/cards/<id>` |
| Care plan requests | home (tool live, active plan): "Request an improvement" | form with Kind of request / Which tool? | `src/care.js`; `/api/c/<slug>/care` |
| Client photos (pt) | home, Photos panel at the foot (not in Preview as) | add / edit / remove | `src/photos.js` |
| Search (client) | box beside the client name | type words or `#133`; Enter opens top result | `searchBox`, `searchView` (browser only) |

## Command center (`#/command/...`, Positive Tribes only)

Tabs: Today, Clients, Care plans, Documents, Timeline, Map, Donated, Playbook. "Search all clients" beside the heading.

| Feature | Route | How to reach / key controls | Code / API |
|---|---|---|---|
| Today | `#/command` | Your move (Now, Needs a reply, New answers, bill and schedule, Needs attention), Waiting on clients, Coming up, Recent, This week tiles and folded lines (Website, Automations, Projects, PoCs, Client feedback, Email filing) | `renderToday` in `public/command.js` (Automations: `automationsPart`, data `src/automations.js` + `src/jobs.js`); `GET /api/admin/overview` |
| New from clients | `#/command/inbox` | bell footer "See all N"; Clear / Clear all; Patch panel | `renderInbox`; `GET /api/admin/inbox` |
| Clients | `#/command/clients` | one card per client ("N new in the hub") | `GET /api/admin/overview` |
| One client | `#/command/client/<Salesforce Account Id>` | click a client card; notes, next steps, activity, New in the hub | `GET /api/admin/clients/<id>` (needs Salesforce; empty locally) |
| Care plans | `#/command/care` | Overview sub-tab | `GET /api/admin/care` |
| Triage (Patch) | `#/command/care/triage` (old `#/command/triage`) | queue, trust, client rules, models, "What Patch may say" | `GET /api/admin/triage` |
| Documents | `#/command/documents` | add/edit form (collapsed), client cards (collapsed), drag to folders | `/api/admin/documents` |
| Timeline | `#/command/timeline` | "+ Add to the timeline", click a bar to edit, Depends on list | `renderTimeline`; `/api/admin/timeline` |
| Map | `#/command/map` | Needs a look, per-client and per-project cards, risk flags linking to cards | `src/map.js`; `GET /api/admin/map` |
| Donated | `#/command/donated` | year chips, CSV per client | `GET /api/admin/donated` |
| Playbook | `#/command/playbook` | commands with Copy, kits | `src/playbook-data.js` |
| Ideas | `#/command/ideas` | lightbulb in the bar | ideas queue |
| Search all clients | box beside the heading | filters: clients, type, status, when | `GET /api/admin/search` |

## Smoke list

One line per screen: test person, route, then any number of `"text"` that must be on the screen (folded sections
count) and `!"text"` that must not be (use these for privacy: one client's words on another's screen, a hidden
document on a client's screen). `verify.mjs` opens each in a fresh tab and
fails it on a page error, a console error, an API call answering 4xx/5xx (except the local-only gaps), the error box,
a blank screen, or missing text. Add a line whenever a screen is added.

```smoke
# Client people
dana@example.org   #/demo/home           "Scheduler"
dana@example.org   #/demo/backlog        "Which gyms go first" !"Internal draft"
dana@example.org   #/demo/backlog        "Added by you"
dana@example.org   #/demo/backlog/955    "Waitlist button"
dana@example.org   #/demo/problems
dana@example.org   #/demo/waiting        "Which gyms go first" "To retest" "Copy link shows no message" !"Logo blurry"
# A test problem says whose move it is: fixed waits on whoever reported it (963, Dana); one we reported waits on no one
dana@example.org   #/demo/backlog/963    "Waiting on Dana Director to retest" "For you" "found at Test 2, step 6" "Ready to retest" "What we changed" "It works, close it" "Still broken"
dana@example.org   #/demo/backlog/964    "Positive Tribes is retesting it"
dana@example.org   #/demo/home           "for you to retest"
sam@example.org    #/demo/backlog/955    "With Positive Tribes"
dana@example.org   #/demo/documents      "Scheduler proposal" !"Internal draft"
dana@example.org   #/demo/timeline
dana@example.org   #/demo/plan           "Train front desk"
dana@example.org   #/demo/ideas
# Sam's question (952) is answered, so it waits on Positive Tribes to close, not on Sam
sam@example.org    #/demo/home           !"Sample Food Bank"
# The reply thread on 952: Positive Tribes' reply and Sam's own, never an email address
sam@example.org    #/demo/backlog/952    "Which do your members read more" "Email first, text later" !"@example.org"
# Pick-list estimate (958): the director ticks parts; staff see the prices only; the approved one (960) greys what was not chosen
dana@example.org   #/demo/backlog/958    "Gym standings" "Add to the build" "Nothing ticked yet"
sam@example.org    #/demo/backlog/958    "Big-screen view" "Your director picks which parts to add" !"Nothing ticked yet"
dana@example.org   #/demo/backlog/959    "Tick the ones you want" "Change #958" "Gym standings"
pt@example.org     #/demo/backlog/960    "2 of 3 parts" "Not chosen" "CSV download"
robin@example.org  #/sample/home         "Pantry App" !"Demo Climbing" !"Scheduler"
robin@example.org  #/sample/backlog      "volunteers" !"Which gyms go first"
# Positive Tribes in a client workspace
pt@example.org     #/demo/home           "Scheduler"
pt@example.org     #/demo/backlog        "Which gyms go first"
pt@example.org     #/demo/waiting        "To retest" "Copy link shows no message" !"Logo blurry"
pt@example.org     #/demo/documents      "Internal draft"
# Command center
pt@example.org     #/command
pt@example.org     #/command/inbox
pt@example.org     #/command/clients
pt@example.org     #/command/care
pt@example.org     #/command/care/triage
pt@example.org     #/command/documents
pt@example.org     #/command/timeline
pt@example.org     #/command/map
pt@example.org     #/command/donated
pt@example.org     #/command/playbook
pt@example.org     #/command/ideas
```

## Keeping this current

When a change adds, moves or renames a screen, tab, route or main control, update its row here and the smoke list in
the same pull request (the `/verify` skill checks this). Run `node scripts/verify.mjs` before calling a hub change done.
