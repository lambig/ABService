CREATE TABLE distribution_occasion (
    distribution_occasion_id BIGSERIAL PRIMARY KEY,
    domain_id VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL CHECK (length(trim(name)) > 0),
    channel VARCHAR(255) NOT NULL CHECK (length(trim(channel)) > 0),
    distributor VARCHAR(255) NOT NULL,
    region VARCHAR(255) NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE distribution_line (
    distribution_line_id BIGSERIAL PRIMARY KEY,
    domain_id VARCHAR(255) NOT NULL UNIQUE,
    distribution_occasion_id BIGINT NOT NULL REFERENCES distribution_occasion(distribution_occasion_id),
    album_id VARCHAR(255) NOT NULL REFERENCES album(domain_id),
    line_position INTEGER NOT NULL CHECK (line_position >= 0),
    price_amount INTEGER CHECK (price_amount >= 0),
    price_currency VARCHAR(3),
    acquisition_method VARCHAR(500) CHECK (length(trim(acquisition_method)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0,
    UNIQUE (distribution_occasion_id, album_id),
    CHECK ((price_amount IS NULL AND price_currency IS NULL)
        OR (price_amount IS NOT NULL AND price_currency IS NOT NULL))
);
CREATE INDEX distribution_line_album ON distribution_line(album_id);

COMMENT ON COLUMN distribution_occasion.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_occasion.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_occasion.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_occasion.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_line.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_line.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_line.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN distribution_line.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
