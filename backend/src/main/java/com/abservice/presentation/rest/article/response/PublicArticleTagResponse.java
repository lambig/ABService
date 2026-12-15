package com.abservice.presentation.rest.article.response;
/** 名前の訂正後も同じURLで記事を探すための公開タグ。 */
public record PublicArticleTagResponse(String tagId, String name) {
}
