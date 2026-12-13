package com.abservice.application.service.distribution;
import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.query.distribution.GetDistributionQuery;
import com.abservice.application.query.distribution.GetDistributionService;
import com.abservice.domain.exception.BusinessRuleViolationException;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository.Revisioned;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.function.Function;
import java.util.Optional;
import lombok.AllArgsConstructor;

/** Shared orchestration for the occasion-wide compare-and-set boundary. */
@ApplicationScoped
@AllArgsConstructor
class DistributionEdits {
    private final DistributionOccasionRepository repository;
    private final GetDistributionService queryService;

    Uni<Revisioned> current(DistributionEditTarget target) {
        return Uni.createFrom()
                .item(
                        () -> target.parsed()
                                .resolve(ValidationException::new))
                .flatMap(this::findCurrent);
    }

    private Uni<Revisioned> findCurrent(DistributionEditTarget.Values target) {
        return repository.findByIdWithRevision(target.id())
                .onItem()
                .ifNull()
                .failWith(
                        () -> EntityNotFoundException.of(
                                "Distribution",
                                target.id()
                                        .value()))
                .map(existing -> requireRevision(existing, target));
    }

    private static Revisioned requireRevision(Revisioned existing, DistributionEditTarget.Values target) {
        return Optional.of(existing)
                .filter(
                        value -> value.revision()
                                .equals(target.revision()))
                .orElseThrow(() -> new ConflictingEditException("Distribution revision changed"));
    }

    static DistributionOccasion transition(DistributionOccasion existing,
            Function<DistributionOccasion, DistributionOccasion> change) {
        try {
            return change.apply(existing);
        } catch (IllegalArgumentException exception) {
            throw new BusinessRuleViolationException("The requested distribution transition is not permitted",
                    exception);
        }
    }

    static DistributionOccasion containing(DistributionOccasion existing, DistributionLine.Id lineId) {
        return Optional.of(existing)
                .filter(
                        value -> value.lines()
                                .stream()
                                .anyMatch(line -> line.hasId(lineId)))
                .orElseThrow(() -> EntityNotFoundException.of("Distribution line", lineId.value()));
    }

    Uni<DistributionOutput> save(Revisioned previous, DistributionOccasion changed) {
        return repository.update(changed, previous.revision())
                .flatMap(this::output);
    }

    Uni<DistributionOutput> output(Revisioned saved) {
        return queryService.query(
                new GetDistributionQuery(saved.occasion()
                        .id()
                        .value()))
                .map(DistributionOutput::new);
    }
}
