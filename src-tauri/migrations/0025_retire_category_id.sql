-- V3.3 T35: tags live only in the join tables (T32). The old first-tag columns are emptied,
-- not back-filled: since T32 they are stale, and copying them back would restore removed tags (QA-N3).
-- The columns stay because SQLite cannot drop a foreign-key column without a table rebuild (MF-35).
UPDATE activity_objects SET category_id = NULL WHERE category_id IS NOT NULL;
UPDATE templates SET category_id = NULL WHERE category_id IS NOT NULL;
