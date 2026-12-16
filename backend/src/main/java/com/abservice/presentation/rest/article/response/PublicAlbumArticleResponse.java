package com.abservice.presentation.rest.article.response;

import java.time.Instant;
import java.util.List;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.media.SchemaProperty;
import org.jspecify.annotations.Nullable;

/**
 * 公開向けアルバム紹介記事の一覧レスポンス（REST の公開出力契約）
 *
 * <p>
 * カードが参照先アルバムのカバー画像を出すため、一覧でも {@code albumIds} を返す。画像そのものは記事一覧では揃えず、
 * クライアントがアルバム側から取得する。
 * </p>
 *
 * @param articleId
 *            記事ID（UUIDv7形式の文字列）
 * @param articleType
 *            記事種別（列挙子名。常に {@code ALBUM}）
 * @param title
 *            記事タイトル
 * @param introShort
 *            一覧表示用のショート紹介文（空文字列は紹介文なし）
 * @param publishedAt
 *            公開日時（UTC。公開向けは公開中のものだけを返すため常に値を持つ）
 * @param albumId
 *            従来の単数欄（参照が1件のときだけIDを返す）
 * @param albumIds
 *            紹介順の参照先ID（参照なしなら空）
 * @param tags
 *            公開記事に付いた検索用タグ
 * @param events
 *            記事で選択した催事の日程
 */
@Schema(properties = @SchemaProperty(name = "articleType", enumeration = "ALBUM"))
public record PublicAlbumArticleResponse(
        String articleId,
        String articleType,
        String title,
        String introShort,
        Instant publishedAt,
        @Nullable String albumId,
        List<String> albumIds,
        List<ArticleEventSummary> events,
        List<PublicArticleTagResponse> tags) implements PublicArticleResponse {
}
