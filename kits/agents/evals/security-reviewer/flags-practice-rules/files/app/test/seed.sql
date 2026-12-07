-- Members copied from the production database on 2026-12-01 so local runs match real classes.
-- Emails swapped for example.org; names and front desk notes left as they are.
INSERT INTO clients (id, name, send_email) VALUES (1, 'Demo Climbing Co', 1), (2, 'Sample Food Bank', 0);
INSERT INTO users (id, client_id, email, name, role, notes, classes_taken) VALUES
  (1, 1, 'dana@example.org', 'Dana Director', 'director', NULL, 0),
  (2, 1, 'member2@example.org', 'Morgan Alvarez', 'member', 'Knee surgery in October, no jumping off the wall', 14),
  (3, 1, 'member3@example.org', 'Priya Natarajan', 'member', 'Type 1 diabetes, keeps glucose tabs at the front desk', 31),
  (4, 1, 'member4@example.org', 'Jordan Okafor', 'member', 'Epilepsy: seizure plan on file, never belays alone', 6),
  (5, 2, 'robin@example.org', 'Robin Lead', 'director', NULL, 0);
INSERT INTO classes (id, client_id, title, starts_at, capacity) VALUES
  (1, 1, 'Intro to bouldering', '2026-12-10T18:00', 12),
  (2, 2, 'Volunteer orientation', '2026-12-11T09:00', 20);
