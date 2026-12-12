ALTER TABLE distribution_occasion
    ADD COLUMN starts_on DATE,
    ADD COLUMN ends_on DATE,
    ADD CONSTRAINT distribution_period_order CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on);
