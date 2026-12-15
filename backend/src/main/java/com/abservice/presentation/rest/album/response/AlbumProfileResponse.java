package com.abservice.presentation.rest.album.response;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 編集画面に返す分類と原作候補。 */
public record AlbumProfileResponse(int revision, String title, String caption,
        List<AlbumClassificationResponse> classifications, List<String> sources) {
    public record AlbumClassificationResponse(String kind, @Nullable String source) {
    }
}
