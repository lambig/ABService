package com.abservice.presentation.rest.album.request;
import java.util.List;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import org.jspecify.annotations.Nullable;
/** 分類とひとことの置換。明示した空のリストで全分類を解除する。 */
public record SetAlbumProfileRequest(
        @JsonDeserialize(using = AlbumRevisionDeserializer.class) @Nullable Integer expectedRevision,
        @Nullable String caption, @Nullable List<ClassificationRequest> classifications) {
    public record ClassificationRequest(@Nullable String kind, @Nullable String source) {
    }
}
