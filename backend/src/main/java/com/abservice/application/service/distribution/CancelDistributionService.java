package com.abservice.application.service.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/** CancelDistribution through the occasion-wide revision boundary. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class CancelDistributionService implements CommandService<CancelDistributionInput, DistributionOutput> {
    private final DistributionEdits edits;
    @Override
    @WithTransaction
    public Uni<DistributionOutput> execute(CancelDistributionInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> edits.save(
                                existing,
                                DistributionEdits.transition(existing.occasion(), DistributionOccasion::cancel)));
    }
}
