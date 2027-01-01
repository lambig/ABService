-- シノニムの識別子は表記を訂正しても変わらない。
ALTER TABLE tune ADD COLUMN synonyms JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE track_tune ADD COLUMN synonym_id VARCHAR(255),
    ADD CONSTRAINT track_tune_synonym_owner CHECK (synonym_id IS NULL OR tune_id IS NOT NULL);
CREATE INDEX idx_track_tune_reference ON track_tune (tune_id, synonym_id) WHERE tune_id IS NOT NULL;
