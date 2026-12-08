-- Pick-list estimates (2026-12-07). An estimate's lines (change_estimates.lines, JSON) may now be optional, and an
-- optional line may need an earlier line ({label, minutes, optional, needs, note}). The client's director ticks the
-- optional parts they want and approves once; the server works out the total from the ticked lines (never from a
-- total the page sends) and refuses a pick that leaves out a line another one needs.
-- Why: UEP's fundraiser dashboard (#277, 2026-12-07) came as four priced pieces, three of which need the first; they
-- went out as four separate cards plus a long reply. One estimate with optional parts keeps the choice in one place.
-- What was chosen is kept beside what was offered: minutes and price_cents stay the full estimate (every line), and
-- chosen_* hold what the director approved. NULL means not a pick list, or not approved (read COALESCE(chosen_*, ...)).
-- Re-estimating clears them, and the existing version/decided_token guard still applies. Additive only.
ALTER TABLE change_estimates ADD COLUMN chosen_lines TEXT;
ALTER TABLE change_estimates ADD COLUMN chosen_minutes INTEGER CHECK(chosen_minutes IS NULL OR (chosen_minutes BETWEEN 30 AND 12000 AND chosen_minutes % 30 = 0));
ALTER TABLE change_estimates ADD COLUMN chosen_price_cents INTEGER CHECK(chosen_price_cents IS NULL OR chosen_price_cents >= 0);

-- A reply on a question can show a change card under it (Positive Tribes sets it), so the explanation and the pick list
-- sit together. Same client only (checked by the Worker); NULL when the reply shows no card.
ALTER TABLE item_replies ADD COLUMN change_item_id INTEGER REFERENCES items(id);
