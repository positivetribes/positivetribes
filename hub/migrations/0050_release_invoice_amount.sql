-- What the client owes when a phase is accepted, per the signed agreement, in cents. NULL = not entered (the
-- acceptance Task says "amount per the signed agreement", as before). 0 = nothing due on this phase (e.g. a build
-- paid in halves, at signing and at go-live): its sign-off Task is written already Completed, as a dated record of
-- the acceptance, unless billable approved changes ship in it. Set by SQL like the other phase fields. Additive only.
ALTER TABLE releases ADD COLUMN invoice_cents INTEGER CHECK (invoice_cents IS NULL OR invoice_cents BETWEEN 0 AND 100000000);
