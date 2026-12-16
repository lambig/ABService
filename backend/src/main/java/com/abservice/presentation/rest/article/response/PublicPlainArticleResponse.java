package com.abservice.presentation.rest.article.response;

import java.util.List;
import java.time.Instant;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.media.SchemaProperty;

/**
 * 公開向けの、アルバムへの参照を持たない記事の一覧レスポンス（REST の公開出力契約）
 *
 * <p>
 * {@code NOTE} / {@code NEWS} / {@code EVENT} / {@code OTHER}
 * が対象。いずれも項目名の集合が同一のため、種別ごとに型を分けない。
 * </p>
 *
 * @param articleId
 *            記事ID（UUIDv7形式の文字列）
 * @param articleType
 *            記事種別（列挙子名）
 * @param title
 *            記事タイトル
 * @param introShort
 *            一覧表示用のショート紹介文（空文字列は紹介文なし）
 * @param publishedAt
 *            公開日時（UTC。公開向けは公開中のものだけを返すため常に値を持つ）
 * @param tags
 *            公開記事に付いた検索用タグ
 * @param events
 *            記事で選択した催事の日程
 */
@Schema(properties = @SchemaProperty(name = "articleType", enumeration = {"NOTE", "NEWS", "EVENT", "OTHER"}))
public record PublicPlainArticleResponse(
        String articleId,
        String articleType,
        String title,
        String introShort,
        Instant publishedAt,
        List<ArticleEventSummary> events,
        List<PublicArticleTagResponse> tags) implements PublicArticleResponse {
}
