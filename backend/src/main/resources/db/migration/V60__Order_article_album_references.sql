-- 既存の有効・失効参照は先頭の1件。参照のない記事には行を作らない。
ALTER TABLE article_album_reference
    DROP CONSTRAINT article_album_reference_pkey,
    ADD COLUMN reference_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ADD COLUMN position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
    ADD CONSTRAINT article_reference_state CHECK (
        (album_id IS NOT NULL AND former_album_id IS NULL
            AND album_reference_lost_at IS NULL AND album_reference_lost_reason IS NULL)
        OR (album_id IS NULL AND former_album_id IS NOT NULL
            AND album_reference_lost_at IS NOT NULL AND album_reference_lost_reason IS NOT NULL)
    ),
    -- 中央の解除や並べ替えでは、同じトランザクション内で一時的に位置が重なる。
    ADD CONSTRAINT article_reference_position UNIQUE (article_id, position) DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX article_reference_album
    ON article_album_reference (article_id, COALESCE(album_id, former_album_id));

COMMENT ON COLUMN article_album_reference.article_id IS '参照元の記事ID';
COMMENT ON COLUMN article_album_reference.reference_id IS '記事内の参照行の主キー';
COMMENT ON COLUMN article_album_reference.position IS '記事内の紹介順（0始まり）';
