CREATE TABLE event_occurrence (
    event_occurrence_id BIGSERIAL PRIMARY KEY,
    domain_id VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL CHECK (length(trim(name)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE event_day (
    event_day_id BIGSERIAL PRIMARY KEY,
    domain_id VARCHAR(255) NOT NULL UNIQUE,
    event_occurrence_id BIGINT NOT NULL REFERENCES event_occurrence(event_occurrence_id),
    day_position INTEGER NOT NULL CHECK (day_position >= 0),
    occurs_on DATE,
    participation_status VARCHAR(16) NOT NULL
        CHECK (participation_status IN ('NONE', 'CONSIDERING', 'APPLYING', 'APPLIED', 'SELECTED', 'CONFIRMED', 'DECLINED')),
    space_number TEXT,
    decline_reason VARCHAR(32) CHECK (decline_reason IN ('NOT_SELECTED', 'CANCELLED_BY_USER', 'EVENT_CANCELLED')),
    listing_requested BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT event_day_date_unique UNIQUE (event_occurrence_id, occurs_on) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT event_day_position_unique UNIQUE (event_occurrence_id, day_position) DEFERRABLE INITIALLY DEFERRED,
    CHECK ((participation_status = 'CONFIRMED' AND space_number IS NOT NULL AND length(trim(space_number)) > 0)
        OR (participation_status <> 'CONFIRMED' AND space_number IS NULL)),
    CHECK ((participation_status = 'DECLINED' AND decline_reason IS NOT NULL)
        OR (participation_status <> 'DECLINED' AND decline_reason IS NULL))
);
CREATE INDEX event_day_occurrence ON event_day(event_occurrence_id);

COMMENT ON COLUMN event_occurrence.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_occurrence.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_occurrence.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_occurrence.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_day.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_day.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_day.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN event_day.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
