-- Clients whose tools hold health information: none of their request text goes to the AI service (Patch triage and
-- reply drafts). Their requests go straight to the Tribe Guide, the same as a rule-1 screen hit. Set 2026-12-09 after the
-- security review of the board trust sheet found the word screen alone could miss health words and names.
ALTER TABLE clients ADD COLUMN no_ai_text INTEGER NOT NULL DEFAULT 0 CHECK (no_ai_text IN (0, 1));
UPDATE clients SET no_ai_text = 1 WHERE slug IN ('uep', 'parklimson', 'safe', 'jg');
