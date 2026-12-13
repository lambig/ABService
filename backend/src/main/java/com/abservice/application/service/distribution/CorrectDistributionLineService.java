package com.abservice.application.service.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/** CorrectDistributionLine through the occasion-wide revision boundary. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class CorrectDistributionLineService
        implements
            CommandService<CorrectDistributionLineInput, DistributionOutput> {
    private final DistributionEdits edits;
    @Override
    @WithTransaction
    public Uni<DistributionOutput> execute(CorrectDistributionLineInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> input.asValidated(CorrectDistributionLineInput::bodyValues)
                                .flatMap(
                                        value -> edits.save(
                                                existing,
                                                DistributionEdits.transition(
                                                        DistributionEdits
                                                                .containing(existing.occasion(), value.lineId()),
                                                        occasion -> occasion.correctLine(
                                                                value.lineId(),
                                                                value.conditions()
                                                                        .price()
                                                                        .orElse(null),
                                                                value.conditions()
                                                                        .acquisitionMethod()
                                                                        .orElse(null))))));
    }
}
