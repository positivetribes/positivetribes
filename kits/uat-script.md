# Acceptance test (UAT) scripts

How every client's acceptance tests are written, for any project. The client runs them alone, ticks each step, and reports problems in their hub. The requirements file (`kits/requirements.md`) says what each phase must cover; this kit says how the script looks.

## Where it lives

- One Google Doc per client project, "Acceptance tests", in the client's Drive folder. One tab per phase (Phase 1, Phase 2, ...), or per extra test round (such as a Wave 1 test).
- A Markdown copy in the project's repo (`docs/phase-N-uat.md`) is fine for building and reviewing. The Doc is what the client uses: when the two disagree, the Doc wins, so fix the repo copy to match it.

## Layout of a phase tab

1. Title, then date and author.
2. **How this works:** a short numbered list of the round (who runs which tests, how long, where problems go, who signs). Plus what's not in this round, and that the test version has its own data.
3. **Before you start:** the setup (windows, test logins table). Spell out every sign-in step.
4. **Test sequences:** one heading per test, "Test N. Name". Under it, one line saying who runs it, about how long, and what it shows. Then the steps, then **Pass if:** in one sentence.
5. **Reporting a problem:** link to the client's hub problems page. Ask for what went wrong, what they did, what happened, phone or computer, and the step number.
6. **Sign-off:** the block the client signs.

## Steps: a checkbox, with a small step number

- Each step is a checkbox list item (Google Docs `BULLET_CHECKBOX`), never a numbered list, so the client can tick it.
- Each step starts with its number, **test.step**: `4.3` is Test 4, step 3. Type it as text at the start of the step, 8 pt, grey (#737373). Numbering restarts at 1 for each test.
- Say in "How this works" that the small number is the one to quote when reporting a problem, and give "4.3" as the example in Reporting a problem.
- In Markdown copies: `- [ ] 4.3 Book today's date ...` (a changed one: `- [ ] 4.3 · changed Dec 11 Book ...`).
- Each step says what to do, then what they should see.
- When steps are added, removed or split, renumber that test and update any "step N" cross-references in it.
- Once a tab has gone to the client, mark every test or step added or changed after that with a small date right after its number, in the same 8 pt grey: `4.3 · added Dec 11` or `4.3 · changed Dec 11` (on a test heading: `Test 4 · added Dec 11`). Keep the dates when renumbering. A removed step just goes; say so in the hub reply or email that announces the change. (Tammie prints the script, marks it up and notes hub numbers on it, so a dated line shows her what's new; UEP hub idea 12, 2026-12-10.)
- Made-up test data with dates (bookings, missed dates, deadlines) must still work after the testing window ends: set any upcoming date the client opens after the window's last day, and say in the step which date to open. (UEP Test 15 pointed at Dec 6, which passed mid-test; hub #286.)

Why: a client counting checkboxes cites the wrong step, and a long label like "UAT4.11.1" is more than they need (UEP, hub idea 10, 2026-12-09).

## Adding the numbers to a Doc tab with the Docs connector

Read the Doc (the JSON is large: save it and parse it with a script). In the phase's tab, take each paragraph whose list level has no glyph type (a checkbox) under a "Test N." heading, counting from 1 per test. Send one `batchUpdate` with `requiredRevisionId`, working from the highest index down: `insertText` "N.S " at the paragraph's start index, then `updateTextStyle` on the label (not the space) with `fontSize` 8 PT and `foregroundColor` 0.45 grey. Skip a paragraph that already starts with a number. Re-read the tab afterwards and check every step.
