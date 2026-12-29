package com.abservice.presentation.rest.article.response;

/** 掲載指定を変更した記事の編集世代。 */
public record ChangeArticleMenuResponse(String articleId, int revision) {
}
