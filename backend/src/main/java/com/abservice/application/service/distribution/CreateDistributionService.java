package com.abservice.application.service.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

import com.abservice.domain.repository.distribution.DistributionOccasionRepository;
/** Registers an empty draft with validated common conditions. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract(Failure.VALIDATION)
public class CreateDistributionService implements CommandService<CreateDistributionInput, DistributionOutput> {
    private final DistributionOccasionRepository repository;
    private final DistributionEdits edits;
    @Override
    @WithTransaction
    public Uni<DistributionOutput> execute(CreateDistributionInput input) {
        return input.asValidated(CreateDistributionInput::parsed)
                .map(DistributionOccasion::create)
                .flatMap(repository::insert)
                .flatMap(edits::output);
    }
}
