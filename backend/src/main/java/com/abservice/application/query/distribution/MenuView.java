package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 現時点の掲載候補。選択状態や生成結果は保存しない。 */
public record MenuView(String id, int revision, String status, String name, String distributor,
        @Nullable String eventId, @Nullable Integer eventRevision, @Nullable String eventName,
        List<Day> days, List<Line> lines) implements QueryService.Result {
    public record Day(String id, @Nullable String occursOn, String spaceNumber) {
    }
    public record Line(String id, String albumId, String title, int albumRevision, String caption,
            List<Entry> classifications,
            @Nullable String coverImageUrl, @Nullable String coverSha256,
            @Nullable Integer amount, @Nullable String currencyCode, @Nullable Integer fractionDigits,
            @Nullable String acquisitionMethod, List<Intro> intros) {
    }
    public record Entry(String kind, @Nullable String source) {
    }
    public record Intro(String articleId, int revision, String title, String introShort) {
    }
}
