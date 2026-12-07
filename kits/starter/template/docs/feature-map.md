# Feature map

What each feature is, where it lives and how to check it by hand. `npm run verify` runs the smoke list at the end
against a local copy on fake data (scripts/verify-seed.sql). Add a line for every feature and every screen.

| Feature | Route | Who | Code |
|---|---|---|---|
| Health check (public) | GET /health | anyone | src/index.js |
| Home page | GET / | any signed-in user | src/page.js |
| Who am I | GET /api/me | any signed-in user | src/index.js |
| List items | GET /api/items | any signed-in user, own client only | src/items.js |
| Add item | POST /api/items | any signed-in user | src/items.js |
| Mark done | PATCH /api/items/:id | any signed-in user, own client only | src/items.js |
| Delete item | DELETE /api/items/:id | admin, pt | src/items.js |

## Smoke list

One line per check: who (an email from the seed, or `-` for nobody), method, path, expected status, then text the
response must show ("...") and must not show (!"..."). The must-not checks are the privacy ones: another client's data
never shows.

```smoke
-                   GET    /health          200
-                   GET    /api/items       401
admin@example.org   GET    /                200  "Signed in as Avery Admin" "Order chalk" !"Other client task"
member@example.org  GET    /api/items       200  "Order chalk" !"Other client task"
member@example.org  DELETE /api/items/1     403
other@example.org   GET    /api/items       200  "Other client task" !"Order chalk"
stranger@example.org GET   /api/items       401
```
