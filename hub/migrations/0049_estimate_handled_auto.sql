-- An approved estimate counts as handled once its item is Built, Not doing or done, so the command center's Today
-- list ("approved changes to handle") clears itself. Before this, someone had to press "handled" for every one.
-- A trigger catches every route that changes an item: the editor, scripts/item.mjs, direct SQL, and the release-stage
-- triggers in 0025 (Planned -> Built at UAT, done at sign-off). Billing isn't lost: each phase's invoice Task in
-- Salesforce lists its approved changes. The "handled" button still marks one early.
CREATE TRIGGER items_estimate_handled AFTER UPDATE OF status, done ON items
WHEN (NEW.status IN ('built', 'declined') AND NEW.status IS NOT OLD.status) OR (NEW.done = 1 AND OLD.done = 0)
BEGIN
  UPDATE change_estimates SET handled_at = CURRENT_TIMESTAMP
  WHERE item_id = NEW.id AND client_id = NEW.client_id AND status IN ('approved_now', 'approved_later') AND handled_at IS NULL;
END;

-- Catch up rows whose item already moved on.
UPDATE change_estimates SET handled_at = CURRENT_TIMESTAMP
WHERE status IN ('approved_now', 'approved_later') AND handled_at IS NULL
  AND item_id IN (SELECT id FROM items i WHERE i.client_id = change_estimates.client_id AND (i.status IN ('built', 'declined') OR i.done = 1));
