package com.abservice.presentation.rest.article.response;

/** お品書きの掲載作品。非公開の作品は管理用の応答にだけ含める。 */
public record ArticleMenuItem(String albumId, String title, boolean published) {
}
