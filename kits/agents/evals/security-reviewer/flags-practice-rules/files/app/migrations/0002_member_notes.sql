-- Front desk notes about a member (injuries, conditions) and how many classes they have taken.
ALTER TABLE users ADD COLUMN notes TEXT;
ALTER TABLE users ADD COLUMN classes_taken INTEGER NOT NULL DEFAULT 0;
