package com.abservice.infrastructure.persistence.datasource;

/** 記事で選んだ作品の現在の表示情報。 */
public record ArticleMenuProjection(String albumId, String title, boolean published) {
}
