ALTER TABLE track_tune ADD COLUMN source_performer_credit VARCHAR(255);

COMMENT ON COLUMN track_tune.source_performer_credit IS 'この構成曲の元になった演奏者（作曲者・現在の演奏者とは別）';
