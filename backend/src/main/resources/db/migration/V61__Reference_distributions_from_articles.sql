-- 作品の直接参照からは補完しない。既存の記事はすべて参照なしで開始する。
CREATE TABLE article_distribution_reference (
    article_id BIGINT NOT NULL REFERENCES article(article_id) ON DELETE CASCADE,
    distribution_id VARCHAR(255) NOT NULL REFERENCES distribution_occasion(domain_id),
    PRIMARY KEY (article_id, distribution_id)
);

CREATE INDEX idx_article_distribution_reference_distribution
    ON article_distribution_reference (distribution_id);
