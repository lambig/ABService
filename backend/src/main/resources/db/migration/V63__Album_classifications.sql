-- アルバムに任意のひとことを持つ。空のときは表示しない。
ALTER TABLE album ADD COLUMN caption varchar(120) NOT NULL DEFAULT '';
CREATE TABLE arrangement_source (
    source_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    CONSTRAINT arrangement_source_name CHECK (name = btrim(name) AND name <> '')
);

-- position=0 が先頭。同じ作品の複数のアレンジは原作ごとに区別する。
CREATE TABLE album_classification (
    album_id bigint NOT NULL REFERENCES album(album_id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 0),
    kind varchar(16) NOT NULL CHECK (kind IN ('TRAD','ORIGINAL','ARRANGEMENT')),
    source_id bigint REFERENCES arrangement_source(source_id),
    PRIMARY KEY (album_id, position),
    CONSTRAINT arrangement_requires_source CHECK ((kind = 'ARRANGEMENT') = (source_id IS NOT NULL))
);
CREATE UNIQUE INDEX album_classification_once ON album_classification(album_id,kind) WHERE source_id IS NULL;
CREATE UNIQUE INDEX album_classification_source_once ON album_classification(album_id,source_id) WHERE source_id IS NOT NULL;