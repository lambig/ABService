package com.abservice.application.query.album;
import com.abservice.application.query.QueryService;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 原作名候補を含む編集画面向けの分類情報。 */
public record AlbumProfileView(int revision, String title, String caption, List<Entry> classifications,
        List<String> sources) implements QueryService.Result {
    public record Entry(String kind, @Nullable String source) {
    }
}
