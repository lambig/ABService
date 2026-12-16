package com.abservice.presentation.rest.distribution.response;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 現時点の掲載候補。選択状態や生成結果は保存しない。 */
public record MenuResponse(String id, int revision, String status, String name, String distributor,
        @Nullable String eventId, @Nullable Integer eventRevision, @Nullable String eventName,
        List<MenuDayResponse> days, List<MenuLineResponse> lines) {
    public record MenuDayResponse(String id, @Nullable String occursOn, String spaceNumber) {
    }
    public record MenuLineResponse(String id, String albumId, String title, int albumRevision, String caption,
            List<MenuClassificationResponse> classifications,
            @Nullable String coverImageUrl, @Nullable String coverSha256,
            @Nullable Integer amount, @Nullable String currencyCode, @Nullable Integer fractionDigits,
            @Nullable String acquisitionMethod, List<MenuIntroResponse> intros) {
    }
    public record MenuClassificationResponse(String kind, @Nullable String source) {
    }
    public record MenuIntroResponse(String articleId, int revision, String title, String introShort) {
    }
}
