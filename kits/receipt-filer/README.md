# Receipt filer kit

Files expense receipts without anyone touching them: every hour a Google Apps Script finds receipt emails from allowed senders, saves
each PDF to a Drive folder (or a PDF of the email when it has none, such as a coffee-shop receipt), sends the PDFs to
QuickBooks Online's receipt address, and labels the thread `Receipts/Filed` so it's handled once. A person still
reviews each receipt in QuickBooks (Receipts › For review) and clicks **Match** against the bank-feed line, which is
the approval step. Saves a few minutes per receipt and the "where's that receipt?" hunt at tax time. Costs nothing to run.

Built for Positive Tribes' own books (Dec 2026). It's reusable for any client on Google Workspace + QuickBooks Online:
only the Script properties change.

**Why Apps Script and not a Worker:** it runs inside Google as the mailbox owner, so no Gmail token is stored anywhere,
and Gmail, Drive and triggers are built in. A Worker would need a long-lived Gmail refresh token kept as a secret.

**Security shape:**
- Only mail from `ALLOWED_SENDERS` is filed, and only when Gmail's own Authentication-Results header (the top one; any
  below it came with the message) shows the sender's domain passed DKIM or SPF. A Gmail `from:` search also matches
  display names, so it is not an identity check. Other matching mail is labelled `Receipts/Skipped` and left alone.
- The plus address is not a secret: anyone can write to it, which is why the sender check exists.
- Only real PDFs (they start with `%PDF-`, 10 MB at most) go to Drive and QuickBooks; other attachments never leave.
  An email with no PDF is saved as a PDF of its plain text, so the sender's remote images and trackers aren't fetched.
- Scopes: Apps Script's `GmailApp` and `DriveApp` services only run with full Gmail (`mail.google.com`) and full Drive.
  Narrower scopes would mean rewriting it on the Gmail and Drive REST APIs. The script runs only as the mailbox owner, and
  only that owner can edit it.
- The failure email carries only a count and Gmail links; causes go to the script's Executions log.
- Heartbeat (2026-12-08, `kits/automations`): with the optional `HC_PING_URL` Script property, each run pings Healthchecks.io
  (`/fail` with a count when a receipt or the run fails), so a stopped trigger is noticed. It needs one more scope,
  `script.external_request` (outbound fetch, used only for that ping): after updating the code, run `setup` once to re-authorize.

## Files

| File | What |
|---|---|
| `Code.gs` | the script: `fileReceipts` (hourly job), `setup` (labels + trigger), `markExistingAsFiled` (one-time baseline) |
| `appsscript.json` | manifest: time zone and the scopes it asks for (Gmail, Drive, triggers, your email for alerts) |

## Install (about 10 minutes, once)

1. Signed in as the mailbox that receives receipts, open <https://script.google.com> › **New project**, name it
   "Receipt filer". Replace `Code.gs` with this kit's `Code.gs`. In Project Settings tick **Show "appsscript.json"**
   and replace it with this kit's file.
2. Project Settings › **Script properties**:
   - `RECEIPTS_FOLDER_ID`: the Drive folder id (the part after `/folders/` in its URL).
   - `QUERY`: the Gmail search that finds receipts, for example
     `(to:you+receipts@example.org OR (from:you@example.com subject:Fwd subject:(receipt OR invoice OR order)))`.
     The plus address gives you a place to forward any receipt; the second part catches receipts forwarded from a
     personal account.
   - `ALLOWED_SENDERS`: comma-separated addresses whose mail is filed, for example
     `you@example.com, you@example.org, billing@vendor.example`. Add a vendor's address when its receipts arrive
     directly or by auto-forward (Gmail auto-forwarding keeps the vendor as the sender).
   - `QBO_ADDRESS` (add when you have it): the address QuickBooks › Accounting › **Receipts** shows in its banner
     ("…by sending files to:", in Dec 2026 a `+expenses` address at the assist.intuit.com domain). The banner says anyone can send
     to it: under **Manage email settings**, limit it to the mailbox's address if QuickBooks offers that. Without this
     property the script only files to Drive.
     When an email carries several PDFs and some are named "receipt" (Stripe-billed vendors attach an invoice and a
     receipt for one charge), only those go to QuickBooks, so one charge makes one expense; Drive keeps them all.
   - `ALERT_TO` (optional): an internal address for failure emails; defaults to the mailbox.
3. Run **`markExistingAsFiled`** once if receipts from the last 14 days were already handled by hand (otherwise they're
   filed again). Approve the permission prompt.
4. Run **`setup`**. Its log says how many receipts are pending and whether QuickBooks forwarding is on.
5. Optional, for receipts that arrive at a personal Gmail: in that account, Settings › Forwarding › add the plus
   address and confirm the code it sends; then a filter like `from:(billing@vendor.example)` › **Forward to** it.

## Operating

- **Failures:** a receipt that can't be filed gets the `Receipts/Error` label and one email lists it. Fix the cause,
  remove the label, and the next hourly run retries. Apps Script also emails a daily summary if the job itself fails.
- **Names in Drive:** `YYYY-MM-DD Vendor $amount (original file).pdf`. The amount appears only when the email labels it
  (Amount paid, Total…); the vendor is the original sender of a forwarded email.
- **Skipped:** mail that matched `QUERY` but not an allowed, authenticated sender gets `Receipts/Skipped`. If it was a
  real receipt, add the sender to `ALLOWED_SENDERS` and remove the label.
- **Not handled:** receipts older than 14 days, later replies in a thread already filed, more than 20 new threads in one hour (the rest wait for the next run),
  and anything that doesn't match `QUERY`. Forward those to the plus address.
- **Claude's QuickBooks plugin is a manual fallback only:** this kit files receipts. Use the plugin just to attach
  a receipt the kit missed (paid personally, not emailed), with Eric's OK, so QuickBooks never gets the same receipt twice.
- **Stop it:** delete the trigger (Triggers, clock icon) or the project.
