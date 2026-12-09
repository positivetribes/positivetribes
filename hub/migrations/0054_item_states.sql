-- Item state changes, so a bell row can say what an item was and what it went to (Eric, 2026-12-08: "have bell
-- notifications show the hub item for each notification and the status it was and the status it went to").
-- Written by triggers on items, so every path that changes an item is covered: the app, scripts, and the release
-- triggers in 0025 (which log their event before they update the item, so the events table alone can't say this).
-- A state is one word per kind (src/itemstate.js turns it into the words people see):
--   change, problem: new | planned | built | declined | closed     question: open | answered | closed
--   request (and anything else): open | closed
CREATE TABLE item_states (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  item_id INTEGER NOT NULL,
  state_from TEXT NOT NULL DEFAULT '',
  state_to TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX item_states_client ON item_states(client_id, at);
CREATE INDEX item_states_item ON item_states(item_id, id);

CREATE TRIGGER items_state_added AFTER INSERT ON items
BEGIN
  INSERT INTO item_states (client_id, item_id, state_from, state_to) VALUES (NEW.client_id, NEW.id, '',
    CASE WHEN NEW.kind IN ('change', 'problem') THEN CASE WHEN NEW.status = 'declined' THEN 'declined' WHEN NEW.done = 1 THEN 'closed' ELSE NEW.status END
         WHEN NEW.kind = 'question' THEN CASE WHEN NEW.done = 1 THEN 'closed' WHEN NEW.answer <> '' THEN 'answered' ELSE 'open' END
         ELSE CASE WHEN NEW.done = 1 THEN 'closed' ELSE 'open' END END);
END;

CREATE TRIGGER items_state_changed AFTER UPDATE OF status, done, answer, kind ON items
WHEN (CASE WHEN OLD.kind IN ('change', 'problem') THEN CASE WHEN OLD.status = 'declined' THEN 'declined' WHEN OLD.done = 1 THEN 'closed' ELSE OLD.status END
           WHEN OLD.kind = 'question' THEN CASE WHEN OLD.done = 1 THEN 'closed' WHEN OLD.answer <> '' THEN 'answered' ELSE 'open' END
           ELSE CASE WHEN OLD.done = 1 THEN 'closed' ELSE 'open' END END)
  <> (CASE WHEN NEW.kind IN ('change', 'problem') THEN CASE WHEN NEW.status = 'declined' THEN 'declined' WHEN NEW.done = 1 THEN 'closed' ELSE NEW.status END
           WHEN NEW.kind = 'question' THEN CASE WHEN NEW.done = 1 THEN 'closed' WHEN NEW.answer <> '' THEN 'answered' ELSE 'open' END
           ELSE CASE WHEN NEW.done = 1 THEN 'closed' ELSE 'open' END END)
BEGIN
  INSERT INTO item_states (client_id, item_id, state_from, state_to) VALUES (NEW.client_id, NEW.id,
    CASE WHEN OLD.kind IN ('change', 'problem') THEN CASE WHEN OLD.status = 'declined' THEN 'declined' WHEN OLD.done = 1 THEN 'closed' ELSE OLD.status END
         WHEN OLD.kind = 'question' THEN CASE WHEN OLD.done = 1 THEN 'closed' WHEN OLD.answer <> '' THEN 'answered' ELSE 'open' END
         ELSE CASE WHEN OLD.done = 1 THEN 'closed' ELSE 'open' END END,
    CASE WHEN NEW.kind IN ('change', 'problem') THEN CASE WHEN NEW.status = 'declined' THEN 'declined' WHEN NEW.done = 1 THEN 'closed' ELSE NEW.status END
         WHEN NEW.kind = 'question' THEN CASE WHEN NEW.done = 1 THEN 'closed' WHEN NEW.answer <> '' THEN 'answered' ELSE 'open' END
         ELSE CASE WHEN NEW.done = 1 THEN 'closed' ELSE 'open' END END);
END;
