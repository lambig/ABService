package com.abservice.presentation.rest.article.response;

import java.time.Instant;
import org.jspecify.annotations.Nullable;

/**
 * 紹介順に並ぶ記事の作品参照1件。有効時は現在のID、失効時は旧IDと失効の記録を持つ。
 *
 * @param albumId
 *            有効な参照先のID
 * @param formerAlbumId
 *            失効した参照先の旧ID
 * @param albumReferenceLostAt
 *            最初に失効した日時
 * @param albumReferenceLostReason
 *            失効理由のコード
 */
public record AdminArticleAlbumReferenceResponse(
        @Nullable String albumId,
        @Nullable String formerAlbumId,
        @Nullable Instant albumReferenceLostAt,
        @Nullable String albumReferenceLostReason) {
}
