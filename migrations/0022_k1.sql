-- K-1 import. A K-1 is a document with doc_type 'k1' and its tax year. The Owner uploads
-- it in Settings and confirms the investor for each file. Investors never see one while the legal hold is on
--. Keeps Tally stores the K-1s the CPA prepares; it makes none.
ALTER TABLE documents ADD COLUMN doc_type TEXT;
ALTER TABLE documents ADD COLUMN tax_year INTEGER;
