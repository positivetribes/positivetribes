-- Every client-owned table has client_id. The Worker takes it from the signed-in user, never from the request.
CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  send_email INTEGER NOT NULL DEFAULT 0 -- 1 only once the client has agreed to emails from the app
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  email TEXT NOT NULL UNIQUE, -- stored lowercase
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('pt', 'admin', 'member'))
);

-- Example feature table: rename or replace it with the app's own.
CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX items_client ON items (client_id, done);
