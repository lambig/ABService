package com.abservice.presentation.rest.album.response;

import org.jspecify.annotations.Nullable;

/**
 * トラック内のチューン構成1件（REST の公開出力契約）
 *
 * 公開中の曲だけ詳細ページの識別子を持つ。別名や非公開の曲の識別子は渡さない。
 *
 * @param publishedTuneId
 *            公開曲へのリンク先
 * @param seq
 *            トラック内での登場順（1, 2, 3, ...）
 * @param tuneTitle
 *            チューン名（nullable）
 * @param composerCreditOverride
 *            作曲者クレジット（nullable）
 * @param arrangerCreditOverride
 *            アレンジャークレジット（nullable）
 * @param sourcePerformerCredit
 *            この構成曲の元になった演奏者（nullable）
 * @param linkUrl
 *            リンクURL（nullable）
 */
public record TrackTuneResponse(
        int seq,
        @Nullable String tuneTitle,
        @Nullable String composerCreditOverride,
        @Nullable String arrangerCreditOverride,
        @Nullable String sourcePerformerCredit,
        @Nullable String linkUrl, @Nullable String publishedTuneId) {
}
