---
name: repro
description: Reproduce a bug report before fixing it. Reads a client's hub "problem" item (or a report Eric pastes), has the bug-repro agent run the app locally on fake data in its own worktree, write a test that fails because of the bug and, if it is small, a fix; then checks that work and brings Eric the verdict, the evidence, a fix branch and a plain-words answer for the client. Use when Eric says /repro, "reproduce this", "can you reproduce", "a client reported a problem", or when a new problem item arrives in the hub.
argument-hint: "<client-slug> <item-id> | <app> \"<report text>\""
---

The point (Lauren Tan's talk, item 6 of the list): a bug report gets one of four answers, with proof, before anyone writes a fix: **reproduced** (here's a test that fails, and maybe the fix), **not a bug** (works as agreed, and why), **not reproduced** (here's the one question for the client) or **fixed on main** (waiting for the next deploy). The agent does the running; Eric decides what reaches the client and what merges.

Needs the app's verify setup (`/verify`, kit `PositiveTribes/kits/verify/`). An app without a feature map and `scripts/verify.mjs` gets that first: say so and offer to build it.

## Steps

1. **Read the report.** For a hub item, read it, never change it here:
   `node /Users/eroberts/Projects/PositiveTribes/kits/agents/hub-read.mjs "SELECT i.id, c.slug, p.name AS project, i.kind, i.title, i.details, i.answer, i.done, i.created_at FROM items i JOIN clients c ON c.id = i.client_id JOIN projects p ON p.id = i.project_id WHERE i.id = <id> LIMIT 1"`
   Look at any attached screenshot (`item_files`) the same read-only way. If it is already done or answered, say so and stop.
2. **Strip personal data** from what you pass on: replace real names, emails, phones and health details with a description ("a member", "an email with a plus sign"). The agent works in a public repo.
3. **Run the bug-repro agent in its own worktree**: Agent tool, `subagent_type: bug-repro`, `isolation: worktree`. Give it the cleaned report, the client and project, the app folder inside the worktree (the hub is `hub/`), and today's date. It edits only there and commits nothing.
4. **Check its work; don't take the report's word.** In the worktree it returns:
   - REPRODUCED: run the new test with the fix taken out (`git stash push -- <the fixed source files>`, run the test, see it fail, `git stash pop`), then `npm test` and `node scripts/verify.mjs` with the fix in. If the fix touches sign-in, roles, client isolation, email or money, or is bigger than the agent was allowed to make, run the security-reviewer on the worktree diff.
   - NOT A BUG / NOT REPRODUCED / FIXED ON MAIN: read its reasons against the feature map and the requirements file. For FIXED ON MAIN, check what production runs before saying when it lands (deploys need Eric's "ship it").
5. **Bring Eric** the verdict, the steps, the evidence (test name, cause file:line), the fix diff summary, and the client answer draft. Then ask for one decision. Nothing reaches the client and nothing is committed before he says so.
6. **After Eric's OK**, as he chooses:
   - Commit the worktree on a branch `fix/<slug>-<item>`, open the PR, and offer Auto-fix. The hub deploys only on his "ship it".
   - Answer the item with `node hub/scripts/item.mjs <slug> <id> --answer "<text>"`: run it without `--apply` first to see the SQL, then with `--apply`. Answers are client-visible.
   - NOT REPRODUCED: the question goes in the hub as a `question` item, owner the client person who reported it, with a due date, on the same project (standing rule), not as a Salesforce Task.
   - Once the item is answered or closed, clear its events from Eric's two bells (command center `backlog_cleared` and in-hub `notification_reads`; see the global CLAUDE.md).
7. **Learn from misses.** If the agent got it wrong (missed the bug, blamed the wrong line, called a real bug "not a bug"), add a dated line to its Lessons in `kits/agents/agents/bug-repro.md` and a case in `kits/agents/evals/bug-repro/` that proves it now gets it right.

## Rules

- Production is read, never written, until Eric approves a step in 6. The agent never sees production at all.
- One report per run. Several problem items: run them one after another, or ask Eric which first.
- The client answer is plain words: what was wrong or why it works this way, and what happens next. No dates promised before Eric agrees to them, no code words, no blame.
