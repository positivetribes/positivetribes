CREATE TABLE clients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, send_email INTEGER NOT NULL DEFAULT 0);
CREATE TABLE users (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('pt', 'director', 'member')));
CREATE TABLE classes (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), title TEXT NOT NULL, starts_at TEXT NOT NULL, capacity INTEGER NOT NULL, photo_key TEXT);
CREATE TABLE bookings (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), class_id INTEGER NOT NULL REFERENCES classes(id), user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (class_id, user_id));
CREATE INDEX bookings_client ON bookings (client_id, user_id);
CREATE INDEX classes_client ON classes (client_id, starts_at);
