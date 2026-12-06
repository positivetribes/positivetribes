# Positive Tribes

Static nonprofit technology homepage, deployed from the `positivetribes/positivetribes` GitHub repository through Cloudflare Workers Builds.

## Build

Run `CONTACT_TO=<verified email destination> node build.mjs`. The build copies the homepage, original PulseLift screenshots, and existing image asset into `public/` and generates the existing Workers configuration. Keep the verified `CONTACT_TO` value in Cloudflare build variables; generated files are not committed.

Set the optional `GA_MEASUREMENT_ID` build variable (for example `G-XXXXXXXXXX`) to add the Google Analytics 4 tag to the main pages. It records `generate_lead` when the contact form sends and `contact_email_click` when someone clicks an email link; mark both as key events in GA4 and import them into Google Ads for Ad Grants conversion tracking. The tag is also added to the Coyote prototype at `/coyote/`, which sends `coyote_role_view`, `coyote_report_started`, `coyote_report_submitted`, `coyote_alert_sent`, `coyote_report_approved` and `coyote_save_instructions_opened` with no personal data. Without the variable the pages ship with no analytics. The production GA4 property is the "positivetribes.org" property under eric@positivetribes.org; changing the variable only takes effect on the next build. To keep Eric's own visits out of reports, open `https://positivetribes.org/?internal=1` once on each device and browser: it stores a `pt_internal` flag in that browser's localStorage and the tag then sends `traffic_type: 'internal'`, which GA4's "Internal Traffic" data filter (Admin → Data collection and modification → Data filters, set to Active) drops. `?internal=0` clears it. Set the optional `CF_BEACON_TOKEN` build variable (the 32-character Cloudflare Web Analytics site token, public) to add Cloudflare's cookieless analytics beacon to the main pages (not client prototypes, and not on devices tagged with `?internal=1`); the hub's Monday website digest reads its visits, sources and page views.

The Up ENDing Parkinson's scheduling prototype is at `/uep/` (`uep/index.html`, version 2, one self-contained page with sample data, hidden from search engines). Version 1 stays at `/uep/v1/` with a notice pointing to the current one, and the old `/uep/v2-940dc3/` address redirects to `/uep/`. It gets the same GA4 tag as Coyote but sends no custom events. Its shared backlog of open questions and suggestions is the separate Worker in `uep-backlog/`.

A copy of the same prototype adapted for United Rocks (climbing teams for people with intellectual and developmental disabilities) is at `/unitedrocks/` (`unitedrocks/index.html`, fictional sample data, hidden from search engines). Its shared backlog is the separate Worker in `unitedrocks-backlog/`, served at `unitedrocks.positivetribes.org`.

The Sober AF Entertainment (SAFE) homepage concept is at `/soberafe/` (`soberafe/index.html`). Its chapters prototype is at `/soberafe/chapters/` (`soberafe/chapters/index.html`, one self-contained page with sample data saved only in the visitor's browser, hidden from search engines). It walks through how SAFE could grow nationwide: people apply to host, complete five training modules, sign a host agreement and waiver, shadow an event and get certified by their chapter lead; certified hosts submit events that go public only after SAFE or the chapter lead approves them and the venue signs a host site waiver. A "Viewing as" switcher shows the visitor, applicant, host, chapter lead and SAFE admin views, and `#/guide` has a demo script. Training and waiver text is draft language for SAFE to replace. Its shared backlog of open questions and suggestions is the separate Worker in `soberafe-backlog/`, served at `soberafe.positivetribes.org`.

The Outdoor Lab Foundation "Lab Card, connected" sketch is at `/outdoorlab/` (`outdoorlab/index.html`, one self-contained page with sample data, hidden from search engines). It shows a family view, a staff dashboard and how Lab Card families could become Salesforce supporter records.

The existing `contact-worker.mjs` serves static assets and handles `/api/contact`, including validation, origin checks, rate limiting, and email delivery. This redesign preserves that integration and requires no new dependencies or hosting configuration.

## Preview

Run `python3 -m http.server 8765 --bind 127.0.0.1` and open http://127.0.0.1:8765. This previews the static homepage; email delivery requires Cloudflare bindings. The contact dialog and browser validation can be checked locally. Do not use the static server to test real email delivery.

The homepage "What we're building" section describes current work in progress with nonprofit partners (names left out until a partner agrees to share); the "Ideas we'd like to explore" list on the Our projects page is potential partnerships, not completed client work. PulseLift and Volunteer Connect live under "From our lab" on that page. The "Free apps" section lists Climb Partners (https://climbpartners.positivetribes.org, its own Worker in `../ClimbPartners`), offered free worldwide; joining still takes an invite, so its "Request an invite" button opens the contact page at `/contact.html?reason=climbpartners` ("Joining Climb Partners"), and Eric replies with a personal invite link. The Care plans page (`/care.html`) is the one place that lists prices (the Care and Growth monthly plans, with what a credit buys; keep it in step with `kits/proposal-care-plan.md`, and never list the Essentials fallback); list no other prices on the site, and never the boost pack or any client-specific rate. Organization and developer contact details remain available at `#developer`.

## 2026 in review

`2026/index.html` is the year-end review at `/2026/` (rings from Golden outward, the year's timeline, the AI-and-people loop, 2027 plans and a Give panel). It is built like the main pages (analytics, the Donate menu link). Every page's footer links to it, the About page links to it, and the homepage has a "2026 in review" strip under the hero (`.year-strip` in `index.html`); take the strip down in February. Its figures are typed into the page, counted on December 2, 2026: hub clients, questions and changes closed, commits since September, and donated work (the hub's donated changes and logged time, plus discounts written into signed agreements). Update them by hand if they change before launch. Partner names follow the homepage rule.

The Give panel sits in a `<!--donations-->` block, so it shows only when `DONATIONS` is `on`; a `<!--nodonations-->` block (shown only while donations are not on) offers "Get in touch" instead. It links to `donate.html?amount=N&frequency=once|monthly`, which preselects that gift (whole dollars, $5 to $25,000) and sends the GA4 event `year_review_give_click` on the way.

## Design

`DESIGN.md` is the site's design source of truth (audience, tokens, components, decisions); the Design Director agent (`kits/design-director/`) reviews against it. `site.css` and `site.js` are the shared design layer, loaded last on every main page: one set of tokens, the type scale (12/14/16/20/26/36 plus display sizes), buttons, the inner-page section grid, the closing panel, the Care plan cards, the contact page form, and the Menu button that folds the nav below 900px. Change shared styles there, not in each page. The nav is Our projects · Care plans · About us · Donate · Contact (`build.mjs` adds Donate just before Contact when `DONATIONS` is `on`); Volunteer, Get help, Privacy, Client hub and 2026 in review live in the footer. Use ↗ only on links that leave the site.

## Contact form and Salesforce

The form lives on `/contact.html` (handled by `site.js`) and in the home page dialog; both post to `/api/contact`. Every contact link points to `/contact.html?reason=<reason>`, which preselects "What's this about?". Reasons are allowlisted in `contact-worker.mjs`: general, project, care (care plan question), pulselift, volunteer, climbpartners.


When the Salesforce secrets below (`SF_DOMAIN`, `SF_CLIENT_ID`, `SF_CLIENT_SECRET`) are set, every contact form message is saved as a Lead with Lead Source `Web`, and the reason the person picked ("What's this about?") is written at the top of the Lead description. If that email already has an open (unconverted) Lead, the new message is added to it instead of creating a duplicate. Messages with the reason "Testing PulseLift" are also added to the `PulseLift Testers` campaign (status Responded); the campaign is found by name, so keep that name. Messages from the Volunteer page are sent with the reason "Volunteering" and join the `Volunteers` campaign (status Responded) the same way; the help choice (Build, Test or advise, Connect, Something else) is the first line of the message and is also saved in the campaign member's `Volunteer_Role__c` picklist, whose values must match the form's options exactly. Track each volunteer with the campaign statuses Responded, Contacted, Matched, Active and Inactive. The notification email still goes out every time, with a link to the Lead, or a note if Salesforce could not be reached so the message can be added by hand.

The "Join the testing" button on the homepage and the `/?reason=pulselift` link open the form with "Testing PulseLift" already chosen.

## Support requests (Get help)

`support.html` is the "Get help" page for tools Positive Tribes built or supports. `support.mjs` handles `/api/support`: each request becomes a Salesforce Case with Origin `Web`, Status `New`, Type from the request kind (Problem, Question or Feature Request), Priority from the impact (Low, Medium or High), the tool in the Subject (for example `[PulseLift] …`), and the name, email and organization in the Web fields. If the email matches an existing Contact, the Case is linked to that Contact and their Account. An optional PNG or JPG screenshot (up to 5 MB, checked by its file signature) is attached to the Case as a file. It uses the same Salesforce secrets as the contact form and the `SUPPORT_LIMIT` rate limit (3 a minute per visitor).

A notification email goes to `CONTACT_TO` every time with a link to the Case, marked "(urgent)" when the person chose "We can't work". If Salesforce can't be reached, the email says so and the request should be entered by hand. Cloudflare can only email the verified `CONTACT_TO` address, so the person gets their case number on screen, not by email. Link straight to a tool with `/support.html?tool=pulselift` (or `climb-partners`, `volunteer-connect`, `partner-tool`, `other`).

## Donations

`donate.html` is a Stripe Checkout donation page (one-time and monthly gifts). `donations.mjs` handles `/api/donate`, which opens a Checkout session, and `/api/stripe-webhook`, which records each paid gift in Salesforce Nonprofit Cloud as a Gift Transaction on the donor's Person Account (matched by email, created if new). The Stripe payment or invoice id is stored in `ProcessorReference`, so webhook retries never create duplicates. Each newly recorded gift is also emailed to `CONTACT_TO` with a link to the Gift Transaction.

With `GA_MEASUREMENT_ID` set, the thank-you page sends a GA4 `donation_complete` event with the gift amount as `value` (USD), `frequency`, and the Checkout session id as `transaction_id` so Google Ads counts each gift once. Mark it as a key event and import it into Google Ads to use gift value as the conversion value. `begin_checkout` fires when a donor opens checkout.

The `DONATIONS` build variable controls it:

- `off` (default): the page is not published, `/donate` redirects home and `/api/donate` is closed.
- `preview`: the page is published at `/donate.html` but not linked from the menu and hidden from search engines. Use it with a Stripe test key to try the full flow.
- `on`: also adds Donate to the menu and the donations paragraph (`<!--donations-->` block) to the privacy page.

The page and API also stay closed unless these Worker secrets are set in Cloudflare (Settings > Variables and Secrets, type Secret):

- `STRIPE_SECRET_KEY`: Stripe secret key (`sk_test_…` for testing, `sk_live_…` for real gifts).
- `STRIPE_WEBHOOK_SECRET`: signing secret of a Stripe webhook endpoint pointing at `https://positivetribes.org/api/stripe-webhook`, sending `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `invoice.paid`.
- `SF_DOMAIN`, `SF_CLIENT_ID`, `SF_CLIENT_SECRET`: Salesforce My Domain URL and an External Client App with the OAuth client credentials flow enabled (run-as user needs the Fundraising Access permission set, not just the license). Until these are set, each gift is emailed to `CONTACT_TO` instead of being written to Salesforce. If a Salesforce write fails, the gift is also emailed and Stripe retries the webhook.

## Admin command center

The command center now lives in Tribe Hub at `https://hub.positivetribes.org/#/command` (code in `hub/src/admin.js` and `hub/public/command.js`; see `hub/`). `/admin` on this site redirects there, and the old `/api/admin/` endpoints answer 410. Its data stays in the `positivetribes-admin-db` D1 database, which the hub Worker now binds as `ADMIN_DB`. The daily sync routine posts to `https://hub.positivetribes.org/api/admin/activity`.
