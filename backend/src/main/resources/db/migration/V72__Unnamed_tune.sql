-- 無名曲に表示用の語は保存しない。従来の曲名は同じ綴りでも変更しない。
ALTER TABLE tune ALTER COLUMN title DROP NOT NULL,
    ADD CONSTRAINT tune_unnamed_without_synonyms CHECK (title IS NOT NULL OR synonyms = '{}'::jsonb);
