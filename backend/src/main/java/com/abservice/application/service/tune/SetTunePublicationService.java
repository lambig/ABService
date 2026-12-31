package com.abservice.application.service.tune;

import java.util.Optional;

import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.repository.tune.TuneRepository;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/** 作品の公開状態に関係なく、指定した曲だけを公開または非公開にする。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class SetTunePublicationService implements CommandService<SetTunePublicationInput, SetTunePublicationOutput> {
    private final TuneRepository tuneRepository;

    @WithTransaction
    @Override
    public Uni<SetTunePublicationOutput> execute(SetTunePublicationInput input) {
        return input.asValidated(SetTunePublicationInput::parsed)
                .flatMap(
                        id -> tuneRepository.setPublished(
                                id,
                                input.published(),
                                input.expectedRevision())
                                .map(
                                        found -> Optional.of(found)
                                                .filter(Boolean::booleanValue)
                                                .orElseThrow(() -> EntityNotFoundException.of("Tune", id.value()))))
                .replaceWith(new SetTunePublicationOutput(input.published()));
    }
}
