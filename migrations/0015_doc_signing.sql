-- Signature status on documents (AppFolio IM gap 3, free option: no e-sign provider).
-- The owner sends documents himself. "signed" is set only by uploading the signed copy, so every Signed traces to a file.
ALTER TABLE documents ADD COLUMN sign_status TEXT CHECK (sign_status IS NULL OR sign_status IN ('draft', 'sent', 'signed'));
ALTER TABLE documents ADD COLUMN sign_sent_at TEXT;
ALTER TABLE documents ADD COLUMN signed_at TEXT;
ALTER TABLE documents ADD COLUMN signed_doc_id TEXT;   -- on the original: the signed copy
ALTER TABLE documents ADD COLUMN signed_from TEXT;     -- on the signed copy: the original
