package com.abservice.application.service.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/** ChangeDistributionContext through the occasion-wide revision boundary. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class ChangeDistributionContextService
        implements
            CommandService<ChangeDistributionContextInput, DistributionOutput> {
    private final DistributionEdits edits;
    @Override
    @WithTransaction
    public Uni<DistributionOutput> execute(ChangeDistributionContextInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> input.asValidated(
                                value -> value.context()
                                        .parsed())
                                .flatMap(
                                        context -> edits.save(
                                                existing,
                                                DistributionEdits.transition(
                                                        existing.occasion(),
                                                        occasion -> occasion.changeContext(context)))));
    }
}
