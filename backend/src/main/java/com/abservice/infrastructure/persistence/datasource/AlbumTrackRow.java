package com.abservice.infrastructure.persistence.datasource;

import org.jspecify.annotations.Nullable;

/**
 * アルバムのトラックの照会結果1行
 *
 * <p>
 * Query側（CQRS Read）がアルバム本体とは別クエリでトラックを読むための平坦な投影です。エンティティを返すと
 * 親アルバムが遅延プロキシになり、チューン構成の初期化も必要になる（Reactiveではセッション内でも同期初期化
 * できない）ため、必要な列だけを直接受け取ります。
 * </p>
 *
 * @param trackId
 *            トラックのドメインID（UUIDv7形式の文字列）
 * @param trackNo
 *            アルバム内のトラック番号
 * @param title
 *            入力されたトラックタイトル（nullable。null のトラックの名はチューン名を繋いだものになる。#360）
 * @param artistDisplayName
 *            トラック個別のアーティスト表示名（nullable。null はアルバムの名義を継承）
 * @param artistSortKey
 *            トラック個別のアーティストソートキー（nullable）
 * @param sectionKey
 *            作品内の見出しの識別子（nullable）
 * @param sectionTitle
 *            共有する見出し（nullable）
 */
public record AlbumTrackRow(
        String trackId,
        Integer trackNo,
        @Nullable String title,
        @Nullable String artistDisplayName,
        @Nullable String artistSortKey,
        @Nullable Integer sectionKey,
        @Nullable String sectionTitle) {
}
