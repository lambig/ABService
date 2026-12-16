package com.abservice.presentation.rest.article.response;

/** 記事に掲載する催事の管理用の選択状態。 */
public record ArticleEventSelection(String distributionId, String dayId, boolean visible) {

}
