package com.abservice.application.query.album;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.infrastructure.persistence.datasource.AlbumProfileDataSource;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
/** 保存後の表示と分類候補の照会。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND})
public class GetAlbumProfileService implements QueryService<GetAlbumProfileQuery, AlbumProfileView> {
    private final AlbumProfileDataSource profiles;
    @Override
    @WithSession
    public Uni<AlbumProfileView> query(GetAlbumProfileQuery query) {
        return Uni.createFrom().item(
                () -> Album.Id.fromInput(query.id())
                        .resolve(ValidationException::new))
                .flatMap(id -> profiles.find(id.value())).onItem().ifNull()
                .failWith(() -> EntityNotFoundException.of("Album", query.id()))
                .map(GetAlbumProfileService::view);
    }
    private static AlbumProfileView view(AlbumProfileDataSource.Snapshot row) {
        return new AlbumProfileView(
                row.revision(),
                row.title(),
                row.caption(),
                row.classifications().stream()
                        .map(c -> new AlbumProfileView.Entry(c.kind(), c.source())).toList(),
                row.sources());
    }
}
