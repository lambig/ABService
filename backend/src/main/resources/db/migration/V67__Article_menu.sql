-- 紹介作品の失効処理とは独立した、記事ごとの掲載指定。
CREATE TABLE article_menu_album (
    article_id BIGINT NOT NULL REFERENCES article(article_id) ON DELETE CASCADE,
    album_domain_id VARCHAR(255) NOT NULL REFERENCES album(domain_id) ON DELETE RESTRICT,
    PRIMARY KEY (article_id, album_domain_id)
);
CREATE INDEX article_menu_album_target_idx ON article_menu_album(album_domain_id);
CREATE TRIGGER public_data_changed BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON article_menu_album
    FOR EACH STATEMENT EXECUTE FUNCTION advance_public_data_generation();
