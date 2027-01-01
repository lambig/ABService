package com.abservice.presentation.rest.album.response;

import java.util.Map;
import org.jspecify.annotations.Nullable;

/** 紐付けと元の記述、現在のマスタを別々に返し、表示した名前や既定値の書き戻しを防ぐ。 */
public record AdminTrackTuneResponse(int seq, @Nullable String tuneTitle,
        @Nullable String composerCreditOverride, @Nullable String arrangerCreditOverride,
        @Nullable String sourcePerformerCredit, @Nullable String linkUrl, @Nullable String tuneId,
        @Nullable String synonymId, @Nullable String masterTitle, @Nullable String defaultComposerCredit,
        @Nullable String defaultArrangerCredit, @Nullable Map<String, String> synonyms,
        @Nullable String publishedTuneId) {
}
