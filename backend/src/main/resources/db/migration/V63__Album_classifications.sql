-- アルバムに任意のひとことを持つ。空のときは表示しない。
ALTER TABLE album ADD COLUMN caption varchar(120) NOT NULL DEFAULT '';
CREATE TABLE arrangement_source (
    source_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT arrangement_source_name CHECK (name = btrim(name) AND name <> '')
);

-- position=0 が先頭。同じ作品の複数のアレンジは原作ごとに区別する。
CREATE TABLE album_classification (
    classification_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    album_id bigint NOT NULL REFERENCES album(album_id),
    position integer NOT NULL CHECK (position >= 0),
    kind varchar(16) NOT NULL CHECK (kind IN ('TRAD','ORIGINAL','ARRANGEMENT')),
    source_id bigint REFERENCES arrangement_source(source_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by_service VARCHAR(255),
    updated_by_service VARCHAR(255),
    created_by_user VARCHAR(255),
    updated_by_user VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 0,
    UNIQUE (album_id, position),
    CONSTRAINT arrangement_requires_source CHECK ((kind = 'ARRANGEMENT') = (source_id IS NOT NULL))
);
CREATE UNIQUE INDEX album_classification_once ON album_classification(album_id,kind) WHERE source_id IS NULL;
CREATE UNIQUE INDEX album_classification_source_once ON album_classification(album_id,source_id) WHERE source_id IS NOT NULL;

COMMENT ON COLUMN arrangement_source.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN arrangement_source.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN arrangement_source.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN arrangement_source.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN album_classification.created_by_service IS '作成actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN album_classification.updated_by_service IS '更新actorのサービス予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN album_classification.created_by_user IS '作成actorのユーザー予約列（現状は常に未特定＝NULL）';
COMMENT ON COLUMN album_classification.updated_by_user IS '更新actorのユーザー予約列（現状は常に未特定＝NULL）';
