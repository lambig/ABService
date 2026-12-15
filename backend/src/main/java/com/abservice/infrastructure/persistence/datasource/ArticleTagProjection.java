package com.abservice.infrastructure.persistence.datasource;

/** 公開中の記事と同じ版かを確認するため、タグにも記事IDと版を添える。 */
public record ArticleTagProjection(String articleId, Integer revision, String id, String name) {
}
