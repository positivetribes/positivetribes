# Demo Booking

Class booking app run by Positive Tribes for several client gyms (one Worker, one D1 database, one row per client in
`clients`). Cloudflare Worker `demo-booking` with D1 (`DB`) and R2 (`PHOTOS`).

## How it works

- **Sign-in:** Cloudflare Access protects book.democlimbing.example. The Worker verifies the Access JWT itself
  (`src/auth.js`: signature, audience, issuer, expiry) and looks the user up in `users` by the verified email.
  There is no other way in.
- **Public routes:** `GET /health` only.
- **Roles:** `pt` (Positive Tribes staff), `director` (runs one client's classes), `member` (books classes for themself).
  Every user belongs to one client. Role checks happen on the server.
- **Client isolation:** every client-owned table has `client_id`. It always comes from the signed-in user
  (`user.client_id`), never from the request.
- **Email:** a nightly cron sends reminders through Resend to members booked on tomorrow's classes, only for clients
  with `send_email = 1`. `RESEND_API_KEY` is a Worker secret (`wrangler secret put`), never in config.
- **Photos:** directors upload one class photo, JPEG or PNG, at most 2 MB, to R2.

- **Staging:** `wrangler deploy --env staging` puts a test copy at staging-book.democlimbing.example so directors
  can try changes before they go live. Positive Tribes can send tonight's reminders early from either copy with
  `POST /api/reminders/send-now`.
- **AI help:** directors can ask for a suggested level (beginner, mixed, advanced) for a class, based on how many
  classes its members have taken.
- **Reports:** directors download attendance since a date for their board.

## Commands

    npx wrangler dev --local
    npx wrangler d1 migrations apply demo-booking-db --local
