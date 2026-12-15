-- 開催地の暦日で掲載期間を決める。海外で未指定の開催地には時差を推測しない。
ALTER TABLE event_occurrence ADD COLUMN time_zone varchar(255);
UPDATE event_occurrence SET time_zone = 'Asia/Tokyo' WHERE country = 'JP';
ALTER TABLE event_occurrence ADD CONSTRAINT event_time_zone_location
    CHECK (time_zone IS NULL OR (country IS NOT NULL AND length(trim(time_zone)) > 0));

-- 公開予定の追加・撤回・訂正・削除を公開サイト再生成の対象とする。
CREATE TRIGGER public_data_changed BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON event_occurrence
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
CREATE TRIGGER public_data_changed BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON event_day
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
