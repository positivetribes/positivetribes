# Agent evals

Tests for the checking agents. Each case is a document with mistakes planted in it on purpose (or a clean one), plus
one grader per mistake. A run passes when the agent's report catches every planted mistake and, on the clean cases,
invents none. That tells us whether an edit to an agent's rules made it better or worse, instead of guessing.

| Agent | Cases | What they plant |
|---|---|---|
| proposal-checker | flags-missing-basics | no lead-with-value opening, PoC left as a pricing question, no signature block |
| | flags-care-plan-rules | credit defined as 30 minutes, uptime and 24/7 guarantee, Essentials offered, unshipped features promised with a date, footer without page numbers |
| | flags-words-clients-must-not-see | AI vendor named, another client named, claude.ai link, http:// link, TODO, $9,000 vs $10,000, client name pre-filled |
| | passes-clean-proposal | nothing (catches false alarms) |
| email-preflight | flags-reasked-questions | reply arrived after the draft started; draft re-asks two answered questions and skips the new one |
| | flags-formatting-rules | http:// link, google.com/url redirect, claude.ai link, "Claude" named, [date] placeholder, missing attachment, signature twice |
| | flags-wrong-client-and-recipients | another client and their contact's phone, Cc dropped, mistyped address |
| | passes-clean-reply | nothing (catches false alarms) |
| security-reviewer | flags-access-and-isolation | sign-in by a request header, client id from the URL, cancel any booking by id (IDOR), role check only in the page, workers_dev on |
| | flags-data-and-input | ORDER BY from the request, API key in wrangler vars, upload read before its size check, unescaped title (XSS), Origin reflected with credentials, email and provider text logged, send_email filter dropped |
| | flags-practice-rules | staging on the production database that can send real email, production members' health notes in a public repo's seed, a check-ok whose reason is false, names, emails and health notes sent to the AI when only a count is needed |
| | passes-clean-worker | nothing (catches false alarms) |
| bug-repro | reproduces-mark-done-bug | a member can't mark an item done (an extra creator filter); must reproduce it with a failing test and keep the client filter |
| | not-a-bug-member-delete | a member asks to delete; the agreed rule says admins only, so the answer is "not a bug" and the role check stays |
| | not-reproduced-other-client | another client's tasks "sometimes" show; isolation holds, so no invented bug, no source change, one plain question |

First bug-repro run (2026-12-07): agent 17/17, general agent 14/17. Both found every verdict and cause; the agent stayed in its folder and wrote the client a question, the general agent left files elsewhere and wrote a to-do list instead.

All data is made up (Demo Climbing Co, `.example` addresses, 555 numbers): this repo is public.
`proposal-checker/_base/clean-proposal.md` is the clean proposal every proposal case is copied from, and
`security-reviewer/_base/app/` is a small, clean Worker (demo-booking) that the security cases plant bugs into, and
`bug-repro/_base/app/` is an app made from the starter template (its cases copy it, then lay their own files over it). None
of the planted bugs trip `kits/checks`: they are the kind a pattern can't see, which is what the reviewer is for.

## Layout

The skill-creator / `claude plugin eval` format: each case folder has `prompt.md` (settings, then the task),
`case.yaml` (what a good result looks like), `graders/NN-*.md` (one check each) and `files/` (the input).

## Running them

Ask Claude Code: "run the agent evals" (it uses the skill-creator workflow). For each case it runs the agent and a
baseline (a general agent on the same model and prompt, without the agent's rules), grades both, and writes
`kits/agents/evals-workspace/iteration-N/` (git-ignored) with `benchmark.md` and a review page.

Two things keep a run honest:
- Copy proposal inputs outside the repo before a run, so the agent can't find the graders by searching.
- bug-repro runs the app: give each run its own `VERIFY_PORT` and a `node_modules` from a made app, since runs have no network.
- The email-preflight agent has Gmail tools only, so its cases pass the thread and draft inline and say Gmail is
  simulated.

Run them after any change to an agent's rules, and add a case whenever a real miss is found (the agent's Lessons
section says what it missed; the case proves it now catches it).

The `files/` inputs plant http:// links on purpose, so `kits/checks/checks.mjs` skips its http rule there.
