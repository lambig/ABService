ALTER TABLE tune
    ADD COLUMN published BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN score_abc TEXT,
    ADD CONSTRAINT published_tune_has_score CHECK (NOT published OR NULLIF(btrim(score_abc), '') IS NOT NULL);
COMMENT ON COLUMN tune.published IS '作品の公開状態から独立したチューンの公開指定';
COMMENT ON COLUMN tune.score_abc IS '曲ごとの代表譜（ABC記譜）';
