# Tribe Hub design notes

Rules the design-director review set for the hub (kit: `PositiveTribes/kits/design-director/`). Add to this as reviews settle more of them.

## Whose move (item meta line)

Every open item's meta line opens with whose move it is; the party with the move is the only bold text in the line.

- Question: "Waiting on **<owner>**". Change with a proposal: "Positive Tribes is writing the proposal" / "Proposal sent by Positive Tribes".
- Problem: Reported "With **Positive Tribes**"; Fixing "**Positive Tribes** is fixing it"; Fixed "Waiting on **<reporter>** to retest" (or "**Positive Tribes** is retesting it" when we reported it). Then "found at <step>", then "reported by <name>, <date>" ("reported <date>" when the reporter is the retester).
- Retest outcome: filled "It works, close it" + ghost "Still broken" (box "What still goes wrong?", button "Send it back to Positive Tribes"); Still broken returns the problem to Reported with the dated history in the report. On Positive Tribes' view of a client's retest both are ghost (it is their move).
- Links inside meta text inherit the text colour, semibold, underlined (the hub has no base link rule, so a bare link shows the browser's blue).
- One word per state everywhere (pill, line, group heading, email): "retest" for a fixed problem the client checks. Client pill: "Ready to retest" (or "Fixed" when we retest).
- A card that waits on the viewer leads with the action that answers it (Answer / It works, close it + Still broken / the estimate's buttons); Edit goes quiet.

Why: Eric, 2026-12-08, "it's hard for me to know who this is assigned to"; a problem's owner field is a place, not a person.

## Every "waiting on X" state needs a way back

When a state waits on someone, they need an answer for each outcome (done and not done): a fixed problem has "It works, close it" and "Still broken".

## Bell rows

Each bell row about a question, change, problem or request reads: sentence (who did what) / state line / detail / meta.

- State line: muted "#N · Kind ·", then "From → **To**" (bold to-state), or "still <state>" when the row's events are known to have left it as it was (an edit: "#275 · Question · still Closed", so it doesn't read as the person closing it; Eric 2026-12-08), or the current state alone when that isn't known (rows from before the history started, 2026-12-09 03:27 UTC, other than edits); never on a priority change, since priority switches a planned change's word between Planned and On the wishlist. "still" keeps the state's weight and colour; only "· now" is muted. The arrow and the to-state never break apart or inside themselves (one no-wrap unit). If the item has moved since, add a muted " · now <state>". Screen readers hear "From changed to To".
- A row's from → to covers only what that row's own events changed: item_states changes within 1 second of them (`STATE_WINDOW` in `src/itemstate.js`; wider windows caught Positive Tribes' own moves a few seconds later). Both bells use the same rule. Known limit: a Positive Tribes change in the same second as a client's edit is credited to the client's row.
- State words are the card's words. Change: New / Planned ("On the wishlist" for a non-must change) / Built, ready to test / Not doing. Problem: Reported / Fixing / Fixed, ready to retest / Not fixing. Question: Unanswered / Answered. Request: Open. Every kind's closed state is "Closed" (the card's "✓ Closed · …", the "It works, close it" button). Clients see "Ready to retest" / "Ready to test" for built, or "Fixed" for a problem Positive Tribes reported (we retest it).
- A status row with a from → to says "<who> updated 'X'" (Positive Tribes: "updated 'X'"); the line carries the state. Kept as sentences because they say whose move it is: "'X' is ready for you to test" (only when the client retests) and "<who> says 'X' is still broken".
- "#N" in a bell row is plain text: the whole row is the link to that item.

Why: Eric, 2026-12-08, "show the hub item for each notification and the status it was and the status it went to". Review 2026-12-08: "Fixed, ready to retest → Fixed" read as no change, and Positive Tribes' own change showed under a client's name.
