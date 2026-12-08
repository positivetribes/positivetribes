-- Reply threads on questions (2026-12-07). A question used to hold ONE answer in items.answer, written whole by each
-- save, so two people answering at once overwrote each other (Dec 7: a client's save replaced Eric's answer fourteen
-- minutes after he wrote it). Each answer is now its own row; nobody's save touches anyone else's words.
-- items.answer stays: the Worker keeps it equal to the newest reply's text (empty when there is none), so everything
-- that reads "answered" from it (Map, bells, client emails, plan-board links, Waiting on you) behaves as before.
-- client_id is on every row and in every query. author_email is kept only to match the author's own reply after a
-- users row is recreated; it is never sent to anyone.
CREATE TABLE item_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  user_id INTEGER REFERENCES users(id),
  author_email TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  author_pt INTEGER NOT NULL DEFAULT 0 CHECK(author_pt IN (0, 1)),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  edited_at TEXT,
  -- Who last edited it when that was not the author (Positive Tribes fixing a reply), shown as "edited by <name>".
  edited_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX item_replies_item ON item_replies(item_id, id);
CREATE INDEX item_replies_client ON item_replies(client_id, item_id);

-- Every answered question carries its answer over as its first reply, credited to whoever logged the newest
-- 'answered' event on it (their current name if they are still a hub user), else to Positive Tribes.
INSERT INTO item_replies (client_id, item_id, user_id, author_email, author_name, author_pt, body, created_at)
SELECT i.client_id, i.id, u.id, COALESCE(lower(e.actor_email), ''),
       COALESCE(NULLIF(trim(u.name), ''), NULLIF(trim(e.actor_name), ''), 'Positive Tribes'),
       CASE WHEN u.role = 'pt' OR e.id IS NULL OR lower(e.actor_email) LIKE '%@positivetribes.org'
              OR COALESCE(NULLIF(trim(u.name), ''), NULLIF(trim(e.actor_name), '')) IS NULL THEN 1 ELSE 0 END,
       substr(i.answer, 1, 4000), COALESCE(e.at, i.updated_at)
FROM items i
LEFT JOIN events e ON e.id = (
  SELECT id FROM events WHERE client_id = i.client_id AND item_id = i.id AND action = 'answered' ORDER BY id DESC LIMIT 1)
-- One users row at most per event (emails are unique case-sensitively), so no answer can become two replies.
LEFT JOIN users u ON u.id = (SELECT id FROM users WHERE lower(email) = lower(e.actor_email) AND e.actor_email != '' ORDER BY id LIMIT 1)
WHERE i.kind = 'question' AND trim(i.answer) != ''
ORDER BY i.id;
