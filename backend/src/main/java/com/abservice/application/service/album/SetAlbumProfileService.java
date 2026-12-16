package com.abservice.application.service.album;
import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.repository.album.AlbumProfileRepository;
import com.abservice.domain.service.AlbumAccessService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
/** アルバム本体と同じ編集世代で分類を変更する。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class SetAlbumProfileService implements CommandService<SetAlbumProfileInput, SetAlbumProfileOutput> {
    private final AlbumAccessService albums;
    private final AlbumProfileRepository profiles;
    @Override
    @WithTransaction
    public Uni<SetAlbumProfileOutput> execute(SetAlbumProfileInput input) {
        return input.asValidated(SetAlbumProfileInput::parsed)
                .flatMap(this::save);
    }
    private Uni<SetAlbumProfileOutput> save(SetAlbumProfileInput.Parsed input) {
        return albums.findExistingAndClaimEditWithRevision(input.id())
                .flatMap(current -> replace(input, current.revision().value()))
                .map(SetAlbumProfileOutput::new);
    }
    private Uni<Integer> replace(SetAlbumProfileInput.Parsed input, int revision) {
        return revision == input.revision()
                ? profiles.replace(
                        input.id(),
                        input.revision(),
                        input.profile())
                : Uni.createFrom().failure(new ConflictingEditException("Album has changed"));
    }
}
