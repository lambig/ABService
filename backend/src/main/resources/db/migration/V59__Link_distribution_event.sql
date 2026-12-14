ALTER TABLE distribution_occasion
    ADD COLUMN event_domain_id VARCHAR(255) REFERENCES event_occurrence (domain_id);

CREATE INDEX distribution_occasion_event_idx ON distribution_occasion (event_domain_id);
