-- Fake data for local verification runs (scripts/verify.mjs). Never applied to hub-db or any remote database:
-- verify.mjs only runs it with --local against its own folder in .wrangler/verify. This repo is public, so every
-- name, email and word here is made up (example.org addresses only). Store values the way the app writes them
-- (uat_started is a plain YYYY-MM-DD day, not a date-time), or screens fail for reasons real data never has.
INSERT INTO clients (id, slug, name, accent, status) VALUES
  (901, 'demo', 'Demo Climbing Co', '#2f6f8f', 'active'),
  (902, 'sample', 'Sample Food Bank', '#7a5c2e', 'active');

INSERT INTO users (email, name, role, client_id) VALUES
  ('pt@example.org', 'Pat Tribe', 'pt', NULL),
  ('dana@example.org', 'Dana Director', 'ed', 901),
  ('sam@example.org', 'Sam Staff', 'staff', 901),
  ('robin@example.org', 'Robin Lead', 'ed', 902);

INSERT INTO projects (id, client_id, slug, name, phase, position) VALUES
  (911, 901, 'scheduler', 'Scheduler', 'uat', 0),
  (912, 901, 'donors', 'Donor Sync', 'discovery', 1),
  (921, 902, 'pantry', 'Pantry App', 'build', 0);

INSERT INTO releases (id, client_id, project_id, number, name, summary, stage, uat_started, uat_days, signed_off_by, signed_off_email, signed_off_at) VALUES
  (931, 901, 911, 1, 'Phase 1', 'Booking and calendar', 'signed_off', NULL, 30, 'Dana Director', 'dana@example.org', '2026-10-01 18:00:00'),
  (932, 901, 911, 2, 'Phase 2', 'Waitlist and reminders', 'uat', date('now', '-3 days'), 14, '', '', NULL),
  (933, 901, 911, 3, 'Phase 3', 'Reports', 'planned', NULL, 30, '', '', NULL),
  (941, 902, 921, 1, 'Phase 1', 'Intake form', 'building', NULL, 30, '', '', NULL);

INSERT INTO items (id, client_id, project_id, kind, title, details, owner, answer, tier, phase, position, done, due_date, added_by) VALUES
  (951, 901, 911, 'question', 'Which gyms go first in the rollout?', 'We need the order for the pilot.', 'Dana', '', 'must', 'full', 1, 0, date('now', '+5 days'), 'Pat Tribe'),
  (952, 901, 911, 'question', 'Should reminders go by text or email?', '', 'Sam', 'Email first, text later.', 'nice', 'full', 2, 0, '', 'Pat Tribe'),
  (953, 901, 911, 'change', 'Show the coach name on each booking', 'Members ask who is teaching.', '', '', 'must', 'review', 1, 0, '', 'Dana Director'),
  (954, 901, 911, 'change', 'Dark mode for the kiosk', '', '', '', 'idea', 'review', 2, 0, '', 'Sam Staff'),
  (955, 901, 911, 'problem', 'Waitlist button does nothing on iPad', 'Tapped it twice, no change.', '', '', 'must', 'full', 1, 0, '', 'Sam Staff'),
  (956, 901, 912, 'question', 'Who owns the donor export today?', '', 'Dana', '', 'must', 'review', 1, 0, '', 'Pat Tribe'),
  (957, 902, 921, 'question', 'How many volunteers sign in each shift?', '', 'Robin', '', 'must', 'full', 1, 0, '', 'Pat Tribe'),
  (963, 901, 911, 'problem', 'Copy link shows no message', 'The link copied but nothing said so.', 'Test 2, step 6', 'Fixed: the message now shows on top of the box.', 'must', 'full', 2, 0, '', 'Dana Director'),
  (964, 901, 911, 'problem', 'Logo blurry on the kiosk', '', '', 'Fixed with a sharper file.', 'nice', 'full', 3, 0, '', 'Pat Tribe');
-- Fixed problems (status built) wait on whoever reported them to retest: 963 on Dana; 964 was reported by Positive
-- Tribes (Pat Tribe), so it waits on no one at the client.
UPDATE items SET status = 'built' WHERE id IN (963, 964);

-- A question answered by two people (migration 0052): the thread, oldest first; items.answer is the newest reply.
INSERT INTO item_replies (client_id, item_id, user_id, author_email, author_name, author_pt, body, created_at) VALUES
  (901, 952, (SELECT id FROM users WHERE email = 'pt@example.org'), 'pt@example.org', 'Pat Tribe', 1, 'Email works today. Text needs a paid sender, so we could add it in Phase 3. Which do your members read more?', datetime('now', '-2 days')),
  (901, 952, (SELECT id FROM users WHERE email = 'sam@example.org'), 'sam@example.org', 'Sam Staff', 0, 'Email first, text later.', datetime('now', '-1 days'));

-- Pick-list estimates (migration 0053): one sent for the director to pick from, one approved with two of three parts,
-- and a question whose Positive Tribes reply shows the sent one under it.
INSERT INTO items (id, client_id, project_id, kind, title, details, owner, answer, tier, phase, position, done, due_date, added_by) VALUES
  (958, 901, 911, 'change', 'Fundraiser screen for the climb-a-thon', 'Show how the gyms are doing during the event.', '', '', 'nice', 'review', 3, 0, '', 'Dana Director'),
  (959, 901, 911, 'question', 'What should the fundraiser screen show?', '', 'Dana', 'Here are the pieces, priced one by one. Tick the ones you want on the card below.', 'nice', 'full', 3, 0, '', 'Dana Director'),
  (960, 901, 911, 'change', 'Member check-in report', 'A report of who checked in each week.', '', '', 'nice', 'full', 4, 0, '', 'Dana Director');
INSERT INTO change_estimates (item_id, client_id, minutes, rate_cents, price_cents, credits, status, version, offered_at, lines, created_by) VALUES
  (958, 901, 540, 5000, 45000, 18, 'offered', 1, datetime('now', '-1 days'),
   '[{"label":"Gym standings","minutes":180,"note":"Gyms ranked by money raised, updated as gifts come in","optional":true},{"label":"Climbers checked in live","minutes":120,"optional":true,"needs":0},{"label":"Climb tally updated by route leads","minutes":180,"optional":true,"needs":0},{"label":"Big-screen view for the gym TV","minutes":60,"optional":true,"needs":0}]',
   'Pat Tribe');
INSERT INTO change_estimates (item_id, client_id, minutes, rate_cents, price_cents, credits, status, version, offered_at, decided_at, decided_by_user_id, decided_version, decided_token, lines, chosen_lines, chosen_minutes, chosen_price_cents, created_by) VALUES
  (960, 901, 240, 5000, 20000, 8, 'approved_now', 1, datetime('now', '-6 days'), datetime('now', '-4 days'), (SELECT id FROM users WHERE email = 'dana@example.org'), 1, 'seed',
   '[{"label":"Report page","minutes":60},{"label":"Weekly email to the director","minutes":120,"optional":true},{"label":"CSV download","minutes":60,"optional":true}]',
   '[0,2]', 120, 10000, 'Pat Tribe');
UPDATE items SET status = 'planned' WHERE id = 960 AND client_id = 901;
-- A small pick list that fits one care-plan request (2 hours), so "After launch" shows; the care plan is still in setup.
INSERT INTO care_plans (client_id, tier, monthly_credits, status) VALUES (901, 'care', 6, 'setup');
INSERT INTO change_estimates (item_id, client_id, minutes, rate_cents, price_cents, credits, status, version, offered_at, lines, created_by) VALUES
  (954, 901, 90, 5000, 7500, 3, 'offered', 1, datetime('now', '-2 days'),
   '[{"label":"Dark theme for the kiosk","minutes":60,"optional":true},{"label":"Switch on by itself after sunset","minutes":30,"optional":true,"needs":0}]', 'Pat Tribe');
INSERT INTO item_replies (client_id, item_id, user_id, author_email, author_name, author_pt, body, created_at, change_item_id) VALUES
  (901, 959, (SELECT id FROM users WHERE email = 'pt@example.org'), 'pt@example.org', 'Pat Tribe', 1, 'Here are the pieces, priced one by one. Tick the ones you want on the card below.', datetime('now', '-1 days'), 958);

INSERT INTO documents (client_id, project_id, kind, title, url, note, status, visible, position) VALUES
  (901, 911, 'proposal', 'Scheduler proposal', 'https://example.org/proposal.pdf', 'Fake document for local checks.', 'signed', 1, 0),
  (901, 911, 'test_script', 'Phase 2 test script', 'https://example.org/test-script.pdf', '', 'sent', 1, 1),
  (901, NULL, 'other', 'Internal draft (hidden)', 'https://example.org/draft.pdf', '', 'draft', 0, 2);

INSERT INTO timeline_entries (client_id, project_id, release_id, label, start_date, end_date, kind, client_visible) VALUES
  (901, 911, 932, 'Phase 2 build', date('now', '-30 days'), date('now', '+11 days'), 'work', 1),
  (901, 911, NULL, 'Board meeting', date('now', '+20 days'), '', 'milestone', 1),
  (902, 921, 941, 'Phase 1 build', date('now', '-10 days'), date('now', '+40 days'), 'work', 0);

INSERT INTO plan_boards (id, client_id, project_id, title, intro, visible, position) VALUES
  (961, 901, 911, 'Rollout plan', 'Fake rollout board.', 1, 0);
INSERT INTO plan_lanes (id, board_id, client_id, title, position) VALUES
  (971, 961, 901, 'Pilot', 0),
  (972, 961, 901, 'Wave 1', 1);
INSERT INTO plan_cards (board_id, lane_id, client_id, title, owner, due_date, done, position, added_email) VALUES
  (961, 971, 901, 'Train front desk', 'Dana', date('now', '+3 days'), 0, 0, 'pt@example.org'),
  (961, 971, 901, 'Print QR posters', 'Sam', date('now', '-1 days'), 0, 1, 'pt@example.org'),
  (961, 972, 901, 'Invite Wave 1 gyms', 'Positive Tribes', date('now', '+14 days'), 0, 0, 'pt@example.org');
