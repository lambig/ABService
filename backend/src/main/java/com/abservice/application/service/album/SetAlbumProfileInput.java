package com.abservice.application.service.album;
import java.util.List;
import java.util.Optional;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.album.AlbumProfile;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.lib.Result;
import com.abservice.lib.ErrorResult;
import org.jspecify.annotations.Nullable;
/** 編集開始時の世代と順序付きの分類。 */
public record SetAlbumProfileInput(String id, @Nullable Integer expectedRevision, @Nullable String caption,
        @Nullable List<Entry> classifications) implements CommandService.Input<SetAlbumProfileInput> {
    @Override
    public Policy<SetAlbumProfileInput> policy() {
        return new InputPolicy<>(SetAlbumProfileInput::parsed);
    }
    public record Entry(@Nullable String kind, @Nullable String source) {
    }

    record Parsed(Album.Id id, int revision, AlbumProfile profile) {
    }
    private @Nullable List<AlbumProfile.Classification> entries() {
        return Optional.ofNullable(classifications)
                .map(SetAlbumProfileInput::convert)
                .orElse(null);
    }
    private static List<AlbumProfile.Classification> convert(List<Entry> values) {
        return values.stream()
                .map(item -> new AlbumProfile.Classification(item.kind(), item.source())).toList();
    }
    Result<Parsed> parsed() {
        return Optional.ofNullable(expectedRevision)
                .map(
                        revision -> Album.Id.fromInput(id)
                                .flatMap(
                                        albumId -> AlbumProfile.fromInput(caption, entries())
                                                .map(
                                                        profile -> new Parsed(
                                                                albumId,
                                                                revision,
                                                                profile))))
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "expectedRevision",
                                        "Revision required",
                                        "ALBUM_EXPECTED_REVISION_REQUIRED")));
    }
}
