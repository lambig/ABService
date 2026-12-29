package com.abservice.presentation.rest.article.response;

import java.time.Instant;
import java.util.List;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.media.SchemaProperty;

/**
 * 公開向けの、アルバムへの参照を持たない記事の詳細レスポンス（REST の公開出力契約）
 *
 * <p>
 * {@code NOTE} / {@code NEWS} / {@code EVENT} / {@code OTHER}
 * が対象。いずれも項目名の集合が同一のため、種別ごとに型を分けない。アルバム参照に関わる項目名はここに現れない （その概念を持たないため）。
 * </p>
 *
 * @param articleId
 *            記事ID（UUIDv7形式の文字列）
 * @param articleType
 *            記事種別（列挙子名）
 * @param title
 *            記事タイトル
 * @param body
 *            記事本文（空文字列は本文なし。nullは返さない）
 * @param bodyFormat
 *            本文のマークアップ形式（列挙子名）
 * @param publishedAt
 *            公開日時（UTC。公開向けは公開中のものだけを返すため常に値を持つ）
 * @param menuAlbums
 *            お品書きの掲載作品
 * @param tags
 *            記事に付いたタグ名の一覧（名前の昇順）
 * @param events
 *            記事で選択した催事の日程
 */
@Schema(properties = @SchemaProperty(name = "articleType", enumeration = {"NOTE", "NEWS", "EVENT", "OTHER"}))
public record PublicPlainArticleDetailResponse(
        String articleId,
        String articleType,
        String title,
        String body,
        String bodyFormat,
        Instant publishedAt,
        List<String> tags,
        List<ArticleEventDetail> events,
        List<ArticleMenuItem> menuAlbums) implements PublicArticleDetailResponse {
}
