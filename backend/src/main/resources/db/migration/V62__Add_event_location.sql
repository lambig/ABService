ALTER TABLE event_occurrence
    ADD COLUMN country VARCHAR(2),
    ADD COLUMN region VARCHAR(255),
    ADD COLUMN locality VARCHAR(255),
    ADD CONSTRAINT event_location_complete CHECK (
        (country IS NULL AND region IS NULL AND locality IS NULL)
        OR (country IS NOT NULL AND country ~ '^[A-Z]{2}$'
            AND region IS NOT NULL AND length(trim(region)) > 0
            AND locality IS NOT NULL AND length(trim(locality)) > 0)
    );
