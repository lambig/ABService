-- 頒布先は作品ごとの表示順を保つ。既存作品はリンクなし。
ALTER TABLE album ADD COLUMN store_links JSONB NOT NULL DEFAULT '{"items":[]}'::jsonb;
