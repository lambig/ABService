-- 既存の参照は管理専用のまま。記事で明示した頒布機会・日程の組だけを表示に使う。
CREATE TABLE article_event_day (
    article_id BIGINT NOT NULL,
    distribution_id VARCHAR(255) NOT NULL,
    day_id VARCHAR(255) NOT NULL REFERENCES event_day(domain_id),
    PRIMARY KEY (article_id, distribution_id, day_id),
    FOREIGN KEY (article_id, distribution_id)
        REFERENCES article_distribution_reference(article_id, distribution_id) ON DELETE CASCADE
);
CREATE INDEX article_event_day_day_idx ON article_event_day(day_id);

CREATE TRIGGER public_data_changed BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON article_event_day
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
CREATE TRIGGER public_data_changed BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON article_distribution_reference
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
CREATE TRIGGER public_data_changed BEFORE INSERT OR DELETE OR TRUNCATE ON distribution_occasion
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
-- 明細だけの並行訂正は記事補足に影響せず、公開世代の行を取り合わない。
CREATE TRIGGER public_event_changed AFTER UPDATE ON distribution_occasion
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status
                    OR OLD.event_domain_id IS DISTINCT FROM NEW.event_domain_id)
    EXECUTE FUNCTION advance_public_data_generation();
