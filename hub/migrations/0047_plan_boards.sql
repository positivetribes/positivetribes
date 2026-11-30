-- Plan boards: a client-facing whiteboard of tasks in columns (first use: UEP's scheduler rollout, Nov 30, 2026).
-- A board belongs to one client (optionally one project). Positive Tribes makes boards and their columns; the client's
-- people add, edit, move and tick off cards. visible = 0 keeps a board to Positive Tribes until it is ready to show.
-- client_id sits on every row so each query can be fenced to one client.
CREATE TABLE plan_boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  project_id INTEGER REFERENCES projects(id),
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  visible INTEGER NOT NULL DEFAULT 0 CHECK (visible IN (0, 1)),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX plan_boards_client ON plan_boards(client_id, position);

CREATE TABLE plan_lanes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES plan_boards(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX plan_lanes_board ON plan_lanes(board_id, position);

CREATE TABLE plan_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES plan_boards(id),
  lane_id INTEGER NOT NULL REFERENCES plan_lanes(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  done_at TEXT,
  done_by TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  added_email TEXT NOT NULL DEFAULT '',
  -- rev goes up on every edit of the words, owner or date; a save names the rev it started from, so an edit made by
  -- someone else in the meantime is refused (409) instead of overwritten. edited_by names who made the last edit.
  rev INTEGER NOT NULL DEFAULT 0,
  edited_by TEXT NOT NULL DEFAULT '',
  -- A card can follow a hub item (question answered, or item closed) or a client phase (signed off or live): it ticks
  -- itself done once, the first time the board is read after that happens (link_fired = 1), so a later untick stays.
  link_kind TEXT NOT NULL DEFAULT '' CHECK (link_kind IN ('', 'item', 'release')),
  link_id INTEGER,
  link_fired INTEGER NOT NULL DEFAULT 0 CHECK (link_fired IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (due_date = '' OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK ((link_kind = '') = (link_id IS NULL))
);
CREATE INDEX plan_cards_lane ON plan_cards(lane_id, position);
CREATE INDEX plan_cards_client ON plan_cards(client_id, board_id);
