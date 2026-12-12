package com.abservice.application.service.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/** AddDistributionLine through the occasion-wide revision boundary. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class AddDistributionLineService implements CommandService<AddDistributionLineInput, DistributionOutput> {
    private final DistributionEdits edits;
    @Override
    @WithTransaction
    public Uni<DistributionOutput> execute(AddDistributionLineInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> input.asValidated(AddDistributionLineInput::bodyValues)
                                .flatMap(
                                        value -> edits.save(
                                                existing,
                                                DistributionEdits.transition(
                                                        existing.occasion(),
                                                        occasion -> occasion.addAlbum(
                                                                value.albumId(),
                                                                value.conditions()
                                                                        .price()
                                                                        .orElse(null),
                                                                value.conditions()
                                                                        .acquisitionMethod()
                                                                        .orElse(null))))));
    }
}
