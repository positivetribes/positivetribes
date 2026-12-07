# Hard checks kit

Eric's standing rules as checks that fail, so they hold without a reviewer (person or agent) remembering them. From
Lauren Tan's talk on trusting coding agents (Dec 2026): rules files, skills and review agents are soft, agents can
forget them; a check that turns CI red can't be forgotten. Every time the same review comment comes up twice, it
should become a rule here instead.

## What runs

`.github/workflows/checks.yml` on every pull request and on main (read-only token, no secrets):

| Job | What |
|---|---|
| rules | `checks.mjs` (below) and its own tests |
| tests | `npm test` in every Worker folder that has tests |
| hub-verify | `hub/scripts/verify.mjs`: opens every hub screen as each fake test person (see `kits/verify/`) |

## Rules (`checks.mjs`)

| Rule | Where | Fails on |
|---|---|---|
| `secret` | whole repo | API key, token, private key or ping URL shapes |
| `secret-file` | whole repo | a tracked `.dev.vars` or `.env` |
| `cors` | whole repo | `Access-Control-Allow-Origin: *` |
| `action-pin` | whole repo | a GitHub Action used by tag instead of a commit SHA |
| `sql` | new lines | `${...}` inside a `.prepare(` template |
| `http` | new lines | an `http://` link (localhost and example hosts are fine) |
| `personal-data` | new lines | an email outside known/example domains, or a real-looking phone number (555 numbers are fine) |
| `utc-day` | new lines, `hub/src`, `hub/public` | `date('now')` or a stored `*_at` time cut to a day with `.slice(0, 10)` |
| `error-text` | new lines on send paths | logging `error.message` where mail, SMS or push is sent |
| `chat-comment` | new lines, code comments only | a comment that records a conversation ("as discussed", "per our call", "asked for by", "Dana asked", "you wanted") instead of the reason. The reason stays in the code; who asked and when goes in the commit or PR. Quoted UI text and dated lesson/PR references pass. From Lauren Tan's talk: agents fill code with notes about the chat that made them |

"New lines" rules compare with the base branch, so existing code isn't failed; `--all` audits every line.
A deliberate exception is written on the line or the line above: `// check-ok: <rule> <why>`.

```bash
node kits/checks/checks.mjs
```

```bash
node --test kits/checks/checks.test.mjs
```

## Adding a rule

Add it to `RULES` with a one-line fix, write a failing and a passing case in `checks.test.mjs`, run `--all` to see how
noisy it is on old code, and keep it to new lines if old code would fail. Each rule should come from a real finding.

## Audit of old code (2026-12-07, `--all`)

Not failed in CI (new lines only), listed so they can be cleaned up on purpose: about 380 test-fixture emails in
`hub/test/` that use real client contacts' first names on made-up domains; 38 SQL templates with `${...}` (the
infra inventory lists them; most are fixed WHERE fragments); 9 UTC-day uses in the hub (the "not yet converted"
display dates in `hub/CLAUDE.md`); 12 error-text logs, 5 in `hub/src/index.js`.

## Lessons

- 2026-12-07: first version. The checker flagged its own help text and its test file; test strings that contain a
  rule's pattern are built in pieces.
