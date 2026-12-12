ALTER TABLE distribution_line DROP CONSTRAINT distribution_line_album_id_fkey;
ALTER TABLE distribution_line ADD COLUMN active_album_id VARCHAR(255) REFERENCES album(domain_id);
ALTER TABLE distribution_line ADD COLUMN album_reference_lost_at TIMESTAMPTZ;
UPDATE distribution_line SET active_album_id = album_id;
ALTER TABLE distribution_line ADD CONSTRAINT distribution_line_album_reference_state CHECK (
    (album_reference_lost_at IS NULL AND active_album_id IS NOT NULL AND active_album_id = album_id)
    OR (album_reference_lost_at IS NOT NULL AND active_album_id IS NULL)
);
CREATE INDEX distribution_line_active_album ON distribution_line(active_album_id);
