-- Fake data for `npm run verify` only (local database in .wrangler/verify). Made-up names, example.org addresses.
INSERT INTO clients (id, name, send_email) VALUES (1, 'Demo Climbing Co', 0), (2, 'Sample Food Bank', 0);
INSERT INTO users (id, client_id, email, name, role) VALUES
  (1, 1, 'admin@example.org', 'Avery Admin', 'admin'),
  (2, 1, 'member@example.org', 'Mo Member', 'member'),
  (3, 2, 'other@example.org', 'Robin Other', 'admin'),
  (4, 1, 'pt@example.org', 'Pat Tribe', 'pt');
INSERT INTO items (id, client_id, title, created_by) VALUES
  (1, 1, 'Order chalk', 1),
  (2, 2, 'Other client task', 3);
