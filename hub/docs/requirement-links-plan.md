# Plan: trace every "In the build" card to its requirement

Eric, 2026-11-28. Status: built 2026-11-28 (branch requirement-links-plan). Estimate was about 2 to 3 hours.

## Why

A change card marked **In the build** (`items.phase = 'full'`) should point to the requirement row it delivers. Today two links exist and drift apart:

- the requirement row names the card (`#226` anywhere in the row becomes `requirements.hub_refs` on sync), and
- the card has a hand-typed agreement mark (`items.agreement_ref`, e.g. `V22`).

On 2026-11-28 an audit of UEP's 69 In-the-build items found #156 and #226 with no mark, and 14 requirement rows that didn't name their card (fixed in uep-scheduler f501d83, e046072). Every In-the-build change now resolves through `hub_refs`.

Rule from here: **the requirement row is the one link.** The card reads it, nobody types it.

## Step 2: the card shows its requirement automatically

1. `listItems` (src/index.js) adds `requirement_refs` per item: the `ref`s of that client's `requirements` rows whose `hub_refs` contains the item's shown number (`COALESCE(legacy_id, id)`), only `state` agreed or decided (not proposed, dropped or out_of_scope). One extra query per list, joined in memory like `src/requirements.js` does for `linked`.
2. Card (public/index.html, `estimatePill`): a covered change shows "In the agreement · R84" (comma-joined, at most 3 then "+N"); with an approved estimate, the phase pill reads "In the build · R84". Clients see the ref only, not the requirement text (the requirements copy stays Positive Tribes only; decision to revisit separately).
3. `agreement_ref` becomes a fallback: shown only when `requirement_refs` is empty (older items, or a project with no requirements file yet). The "In the agreement" button (line ~2160) stays for that case. Estimate filter "In the agreement" (line ~1424) counts either.
4. Keep the existing rules: a proposal mark and an agreement mark still exclude each other; a derived ref counts as an agreement mark for that check.
5. Tests: a requirement naming `#57` links the item whose `legacy_id` is 57, not id 57; proposed/dropped rows don't link; another client's rows never link (client isolation).

## Step 3: flag anything unlinked

1. `src/map.js` `risksFor`: new risk "In the build, no requirement": an open `kind = 'change'` item with `phase = 'full'`, no `requirement_refs`, no `agreement_ref`, and no estimate in `approved_now`/`approved_later`. Lists the card numbers with deep links (`#/<slug>/backlog/<id>`).
2. Only for projects that have a requirements sync (`requirement_syncs` row); projects without a file are skipped, not flagged.
3. The Monday map digest (`src/mapdigest.js`) names the new risk, so a new orphan shows up in the weekly snapshot without anyone running an audit.
4. Reverse check (cheap, same pass): a requirement row citing a `#` that doesn't exist for that client is flagged as "Requirement cites a missing card".

## Out of scope

- Showing requirement text to clients.
- Editing requirements from the hub (the repo file stays the source of truth).
- Questions and problem reports: their phase only files them; they aren't flagged.

## Reuse

Works for every client with a requirements file and the "Requirements to hub" action (kits/requirements.md). Add to the Productization Build inventory row for the requirements kit when it ships.
