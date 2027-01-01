ALTER TABLE track
    ADD COLUMN section_key INTEGER,
    ADD COLUMN section_title VARCHAR(255),
    ADD CONSTRAINT track_section_pair CHECK (
        (section_key IS NULL AND section_title IS NULL) OR
        (section_key IS NOT NULL AND section_key > 0 AND section_title IS NOT NULL AND btrim(section_title) <> '')
    );
