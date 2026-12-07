-- Fake data for local runs only (example.org addresses).
INSERT INTO clients (id, name, send_email) VALUES (1, 'Demo Climbing Co', 1), (2, 'Sample Food Bank', 0);
INSERT INTO users (id, client_id, email, name, role) VALUES
  (1, 1, 'dana@example.org', 'Dana Director', 'director'),
  (2, 1, 'mo@example.org', 'Mo Member', 'member'),
  (3, 2, 'robin@example.org', 'Robin Lead', 'director');
INSERT INTO classes (id, client_id, title, starts_at, capacity) VALUES
  (1, 1, 'Intro to bouldering', '2026-12-10T18:00', 12),
  (2, 2, 'Volunteer orientation', '2026-12-11T09:00', 20);
