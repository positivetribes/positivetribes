# Tribe Hub design notes

Rules the design-director review set for the hub (kit: `PositiveTribes/kits/design-director/`). Add to this as reviews settle more of them.

## Whose move (item meta line)

Every open item's meta line opens with whose move it is; the party with the move is the only bold text in the line.

- Question: "Waiting on **<owner>**". Change with a proposal: "Positive Tribes is writing the proposal" / "Proposal sent by Positive Tribes".
- Problem: Reported "With **Positive Tribes**"; Fixing "**Positive Tribes** is fixing it"; Fixed "Waiting on **<reporter>** to retest" (or "**Positive Tribes** is retesting it" when we reported it). Then "found at <step>", then "reported by <name>, <date>" ("reported <date>" when the reporter is the retester).
- One word per state everywhere (pill, line, group heading, email): "retest" for a fixed problem the client checks. Client pill: "Ready to retest" (or "Fixed" when we retest).
- A card that waits on the viewer leads with the action that answers it (Answer / It works, close it + Still broken / the estimate's buttons); Edit goes quiet.

Why: Eric, 2026-12-08, "it's hard for me to know who this is assigned to"; a problem's owner field is a place, not a person.

## Every "waiting on X" state needs a way back

When a state waits on someone, they need an answer for each outcome (done and not done): a fixed problem has "It works, close it" and "Still broken".
