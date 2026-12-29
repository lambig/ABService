package com.abservice.presentation.rest.article.response;

import java.time.Instant;
import java.util.List;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.media.SchemaProperty;
import org.jspecify.annotations.Nullable;

/**
 * 管理向けアルバム紹介記事の詳細レスポンス（REST の公開出力契約）
 *
 * <p>
 * 従来の単数4項目は1件のときだけ設定する。複数件から代表作を選ばない。
 * </p>
 *
 * @param articleId
 *            記事ID（UUIDv7形式の文字列）
 * @param revision
 *            編集の世代（更新要求の {@code expectedRevision} へそのまま返す値。DECISIONS 30）
 * @param articleType
 *            記事種別（列挙子名。常に {@code ALBUM}）
 * @param title
 *            記事タイトル
 * @param body
 *            記事本文（空文字列は本文なし。nullは返さない）
 * @param bodyFormat
 *            本文のマークアップ形式（列挙子名）
 * @param introShort
 *            一覧表示用のショート紹介文（空文字列は紹介文なし）
 * @param publishedAt
 *            公開日時（nullable。null は下書き。UTC）
 * @param updatedAtBusiness
 *            業務上の更新日時（nullable。UTC）
 * @param publicFlag
 *            公開フラグ
 * @param albumId
 *            単一の有効な参照先のID（それ以外はnull）
 * @param formerAlbumId
 *            失効した参照先アルバムのID（nullable。参照が失効している場合のみ）
 * @param albumReferenceLostAt
 *            アルバム参照が失効した日時（nullable。UTC）
 * @param albumReferenceLostReason
 *            失効の理由コード（nullable。表示文言はクライアントが決める）
 * @param albumReferences
 *            失効したものを含む紹介順の参照（参照なしなら空）
 * @param distributionIds
 *            記事が言及する頒布機会のID（管理用、昇順）
 * @param menuAlbums
 *            お品書きの掲載作品
 * @param tags
 *            記事に付いたタグの一覧（名前の昇順）
 * @param eventDetails
 *            公開プレビュー用の補足
 * @param events
 *            記事で選択した催事の日程
 */
@Schema(properties = @SchemaProperty(name = "articleType", enumeration = "ALBUM"))
public record AdminAlbumArticleDetailResponse(
        String articleId,
        int revision,
        String articleType,
        String title,
        String body,
        String bodyFormat,
        String introShort,
        @Nullable Instant publishedAt,
        @Nullable Instant updatedAtBusiness,
        boolean publicFlag,
        @Nullable String albumId,
        @Nullable String formerAlbumId,
        @Nullable Instant albumReferenceLostAt,
        @Nullable String albumReferenceLostReason,
        List<AdminArticleAlbumReferenceResponse> albumReferences,
        List<String> distributionIds,
        List<AdminArticleTagResponse> tags,
        List<ArticleEventSelection> events,
        List<ArticleEventDetail> eventDetails,
        List<ArticleMenuItem> menuAlbums) implements AdminArticleDetailResponse {
}
